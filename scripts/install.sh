#!/bin/bash
# =============================================================================
# ownroot - Server installation script
# =============================================================================
# Installs ownroot on a fresh server: checks the machine, installs Docker,
# runs the security checks (scripts/harden-host.sh), downloads the latest
# release, writes .env and starts everything. Safe to run again: an existing
# install keeps its .env and data, and moves to the latest release.
# Supports: Debian 11+, Ubuntu 20.04+ (Docker install also on Fedora, RHEL,
# Rocky, Alma, CentOS; the security checks need Debian or Ubuntu)
#
# Usage: sudo ./install.sh [--mode public|lan] [--domain NAME] [--yes]
#                          [--dir PATH] [--no-harden] | --help
# =============================================================================

set -Ee

# =============================================================================
# CONFIGURATION
# =============================================================================
INSTALL_DIR="${INSTALL_DIR:-/opt/ownroot}"
REPO_URL="${REPO_URL:-https://github.com/florianjs/ownroot.git}"
LOG_FILE="${LOG_FILE:-/var/log/ownroot-install.log}"

MODE="${MODE:-}"     # public | lan
DOMAIN="${DOMAIN:-}" # public mode only
ASSUME_YES=false
HARDEN=true

TOTAL_STEPS=7
STEP=0
CREATED_ENV=false

# =============================================================================
# OUTPUT
# =============================================================================
if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
    RED='\033[0;31m'
    GREEN='\033[0;32m'
    YELLOW='\033[1;33m'
    CYAN='\033[0;36m'
    DIM='\033[2m'
    BOLD='\033[1m'
    NC='\033[0m'
else
    RED='' GREEN='' YELLOW='' CYAN='' DIM='' BOLD='' NC=''
fi

step() {
    STEP=$((STEP + 1))
    echo -e "\n${CYAN}${BOLD}[${STEP}/${TOTAL_STEPS}]${NC} ${BOLD}$1${NC}"
}
log_info() { echo -e "  ${DIM}•${NC} $1"; }
log_success() { echo -e "  ${GREEN}✓${NC} $1"; }
log_warn() { echo -e "  ${YELLOW}!${NC} $1"; }
log_error() { echo -e "  ${RED}✗${NC} $1" >&2; }
die() {
    log_error "$1"
    exit 1
}

# Runs a command with its output in the log file and a spinner on screen.
# On failure, shows the end of the log and stops the installation.
run() {
    local desc=$1
    shift
    echo "=== $(date -u +%T) $desc" >> "$LOG_FILE"
    local status=0
    if [[ -t 1 ]]; then
        "$@" >> "$LOG_FILE" 2>&1 &
        local pid=$! i=0 frames='|/-\'
        while kill -0 "$pid" 2> /dev/null; do
            printf "\r  ${CYAN}%s${NC} %s" "${frames:i++%4:1}" "$desc"
            sleep 0.2
        done
        wait "$pid" || status=$?
        printf "\r\033[K"
    else
        "$@" >> "$LOG_FILE" 2>&1 || status=$?
    fi
    if [[ $status -ne 0 ]]; then
        log_error "$desc failed. Last lines of the log:"
        tail -n 20 "$LOG_FILE" | sed 's/^/      /' >&2
        die "Full log: $LOG_FILE"
    fi
    log_success "$desc"
}

trap 'log_error "Installation stopped (line $LINENO). Log: $LOG_FILE"' ERR

# Yes/no question. With --yes, or without a terminal, the default is the answer.
confirm() {
    local question=$1 default=${2:-n} answer hint="[y/N]"
    [[ $default == y ]] && hint="[Y/n]"
    if [[ $ASSUME_YES == true ]]; then
        [[ $default == y ]]
        return
    fi
    read -rp "  $question $hint " answer < /dev/tty || answer=""
    answer=${answer:-$default}
    [[ $answer =~ ^[Yy] ]]
}

is_domain() {
    [[ $1 =~ ^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$ ]]
}

# A value from the existing .env, or nothing
env_value() {
    [[ -f "$INSTALL_DIR/.env" ]] || return 0
    sed -n "s/^$1=//p" "$INSTALL_DIR/.env" | tail -n 1
}

# =============================================================================
# 1. THE SERVER
# =============================================================================
detect_os() {
    [[ -f /etc/os-release ]] || die "Unable to detect the operating system"
    . /etc/os-release
    OS=$ID
    OS_LIKE=" ${ID_LIKE:-} "
    case $OS in
        ubuntu | debian) PKG_UPDATE="apt-get -o DPkg::Lock::Timeout=120 update -qq"
            PKG_INSTALL="env DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=120 install -y -qq" ;;
        centos | rhel | fedora | rocky | almalinux) PKG_UPDATE="true"
            PKG_INSTALL="dnf install -y -q" ;;
        *)
            if [[ $OS_LIKE == *" debian "* || $OS_LIKE == *" ubuntu "* ]]; then
                die "Unsupported system: $OS. Use Debian or Ubuntu, or install Docker yourself and follow the README."
            fi
            die "Unsupported system: $OS (Debian, Ubuntu, Fedora, RHEL, Rocky, Alma)"
            ;;
    esac
    log_success "System: ${PRETTY_NAME:-$OS}"
}

# What holds a port, Docker's own proxy left out (an earlier ownroot)
port_users() {
    command -v ss > /dev/null 2>&1 || return 0
    ss -Hlnp "$@" 2> /dev/null | grep -v docker-proxy || true
}

preflight_checks() {
    step "Checking the server"

    [[ $EUID -eq 0 ]] || die "Run this script as root: sudo bash $0"
    { : > "$LOG_FILE"; } 2> /dev/null || LOG_FILE=/tmp/ownroot-install.log
    chmod 600 "$LOG_FILE" 2> /dev/null || true

    detect_os

    local ram disk
    ram=$(awk '/^MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)
    disk=$(df -Pm / | awk 'NR==2 {print int($4 / 1024)}')
    if [[ $ram -lt 900 ]]; then
        log_warn "${ram} MB of RAM: 1 GB recommended (the first build needs it)"
        confirm "Continue anyway?" n || exit 1
    else
        log_success "RAM: ${ram} MB"
    fi
    if [[ $disk -lt 4 ]]; then
        log_warn "${disk} GB of free disk: 4 GB recommended"
        confirm "Continue anyway?" n || exit 1
    else
        log_success "Free disk: ${disk} GB"
    fi
}

# =============================================================================
# 2. CONFIGURATION
# =============================================================================
ask_configuration() {
    step "Configuration"

    if [[ -f "$INSTALL_DIR/.env" ]]; then
        local mode domain
        mode=$(env_value NUXT_MODE)
        domain=$(env_value NUXT_DOMAIN)
        log_info "Existing install in $INSTALL_DIR: its settings are kept"
        MODE=${mode:-public}
        DOMAIN=$domain
    fi

    if [[ -z $MODE ]]; then
        if [[ $ASSUME_YES == true ]]; then
            die "Give the mode: --mode public --domain dns.example.com, or --mode lan"
        fi
        echo ""
        echo -e "  ${BOLD}public${NC}  a VPS with a domain name: HTTPS, one private DNS address per device"
        echo -e "  ${BOLD}lan${NC}     a machine at home (NAS, Raspberry Pi): plain DNS on port 53"
        read -rp "  Mode [public]: " MODE < /dev/tty || MODE=""
        MODE=${MODE:-public}
    fi
    [[ $MODE == public || $MODE == lan ]] || die "Mode must be public or lan, not: $MODE"

    if [[ $MODE == public && -z $DOMAIN ]]; then
        [[ $ASSUME_YES != true ]] || die "Public mode needs --domain dns.example.com"
        read -rp "  Domain name pointing at this server (e.g. dns.example.com): " DOMAIN < /dev/tty || DOMAIN=""
    fi
    if [[ $MODE == public ]]; then
        is_domain "$DOMAIN" || die "Not a domain name: ${DOMAIN:-(empty)}"
        log_success "Mode: public, https://$DOMAIN"
    else
        log_success "Mode: lan"
    fi
}

check_dns() {
    [[ $MODE == public ]] || return 0
    command -v getent > /dev/null 2>&1 || return 0
    local public_ip resolved
    public_ip=$(curl -fsS4 --max-time 5 https://api.ipify.org 2> /dev/null || true)
    resolved=$(getent ahostsv4 "$DOMAIN" 2> /dev/null | awk 'NR==1 {print $1}' || true)
    if [[ -z $resolved ]]; then
        log_warn "$DOMAIN does not resolve yet: add an A record pointing to ${public_ip:-this server}"
    elif [[ -n $public_ip && $resolved != "$public_ip" ]]; then
        log_warn "$DOMAIN points to $resolved, but this server is $public_ip"
    else
        log_success "$DOMAIN → $resolved"
        return 0
    fi
    log_info "HTTPS works once the record points here (Caddy keeps retrying)"
    confirm "Continue anyway?" y || exit 1
}

check_ports() {
    local busy
    if [[ $MODE == public ]]; then
        busy=$(port_users -t | awk '$4 ~ /:(80|443)$/')
        if [[ -n $busy ]]; then
            log_warn "Ports 80/443 are used by another program (Caddy needs them for HTTPS):"
            echo "$busy" | sed 's/^/      /'
            confirm "Continue anyway? (Caddy will fail to start)" n || exit 1
        else
            log_success "Ports 80 and 443 free"
        fi
        return 0
    fi

    # LAN mode: port 53 on every address. systemd-resolved holds 127.0.0.53:53
    # on Ubuntu, which blocks it: its stub listener can be turned off.
    busy=$(port_users -tu | awk '$5 ~ /:53$/')
    if [[ -n $busy ]] && grep -q systemd-resolve <<< "$busy" && ! grep -qv systemd-resolve <<< "$busy"; then
        log_warn "systemd-resolved listens on port 53, which ownroot needs in LAN mode"
        if confirm "Turn off its local DNS listener? (this machine then resolves through ownroot's upstream settings)" y; then
            FREE_PORT_53=true
            log_success "Port 53 will be freed"
        else
            die "Port 53 is taken: free it, or use public mode"
        fi
    elif [[ -n $busy ]]; then
        log_warn "Port 53 is used by another program:"
        echo "$busy" | sed 's/^/      /'
        confirm "Continue anyway? (Unbound will fail to start)" n || exit 1
    else
        log_success "Port 53 free"
    fi
    busy=$(port_users -t | awk '$4 ~ /:3000$/')
    [[ -z $busy ]] || log_warn "Port 3000 (dashboard) is already used: the app will fail to start"
}

confirm_plan() {
    local secrets="generated" source="latest release from $REPO_URL"
    [[ -f "$INSTALL_DIR/.env" ]] && secrets="kept from the existing .env"
    [[ -d "$INSTALL_DIR/.git" ]] && source="moved to the latest release"
    echo ""
    echo -e "  ${BOLD}Summary${NC}"
    if [[ $MODE == public ]]; then
        echo -e "    Dashboard        ${CYAN}https://${DOMAIN}${NC}"
    else
        echo -e "    Dashboard        ${CYAN}http://<this machine's IP>:3000${NC}, DNS on port 53"
    fi
    echo -e "    Directory        ${INSTALL_DIR} (${source})"
    echo -e "    Secrets          ${secrets}"
    if [[ $HARDEN == true ]]; then
        echo -e "    Security checks  SSH, brute force, security updates, firewall (asked one by one)"
    else
        echo -e "    Security checks  ${YELLOW}skipped${NC} (run scripts/harden-host.sh later)"
    fi
    echo ""
    log_info "Next: install Docker if needed, then build and start ownroot (about 3 minutes)."
    confirm "Proceed?" y || {
        log_info "Nothing was changed"
        exit 0
    }
}

# =============================================================================
# 3. DOCKER AND PACKAGES
# =============================================================================
install_docker() {
    case $OS in
        ubuntu | debian)
            install -m 0755 -d /etc/apt/keyrings
            curl -fsSL "https://download.docker.com/linux/$OS/gpg" | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
            chmod a+r /etc/apt/keyrings/docker.gpg
            echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/$OS $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
                > /etc/apt/sources.list.d/docker.list
            apt-get -o DPkg::Lock::Timeout=120 update -qq
            DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=120 install -y -qq \
                docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
            ;;
        fedora)
            dnf install -y -q dnf-plugins-core
            dnf config-manager --add-repo https://download.docker.com/linux/fedora/docker-ce.repo
            dnf install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
            ;;
        *)
            dnf install -y -q dnf-plugins-core
            dnf config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
            dnf install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
            ;;
    esac
}

install_dependencies() {
    step "Installing Docker and system packages"

    local missing="" tool
    for tool in curl git gpg; do
        command -v "$tool" > /dev/null 2>&1 || missing+=" $tool"
    done
    if [[ -n $missing ]]; then
        run "Updating package lists" bash -c "$PKG_UPDATE"
        case $OS in
            ubuntu | debian) run "Installing curl, git and gnupg" $PKG_INSTALL curl git gnupg ca-certificates ;;
            *) run "Installing curl and git" $PKG_INSTALL curl git ca-certificates ;;
        esac
    else
        log_success "curl, git and gpg already installed"
    fi

    if command -v docker > /dev/null 2>&1 && docker compose version > /dev/null 2>&1; then
        log_success "Docker $(docker --version | awk '{print $3}' | tr -d ',') already installed"
    else
        run "Installing Docker" install_docker
    fi
    systemctl is-active --quiet docker || run "Starting Docker" systemctl enable --now docker
}

# =============================================================================
# 4. SECURITY CHECKS
# =============================================================================
harden_host() {
    step "Security checks"

    if [[ $HARDEN != true ]]; then
        log_info "Skipped (--no-harden). Run later: ${CYAN}sudo $INSTALL_DIR/scripts/harden-host.sh${NC}"
        return 0
    fi
    if [[ $OS != debian && $OS != ubuntu ]]; then
        log_warn "The security checks support Debian and Ubuntu only: secure SSH and the firewall yourself"
        return 0
    fi

    # The checks ship with ownroot: use the copy about to be installed
    local script
    script=$(mktemp)
    if [[ -n ${RUNNING_FROM_REPO:-} ]]; then
        cp "$RUNNING_FROM_REPO/scripts/harden-host.sh" "$script"
    else
        curl -fsSL --max-time 30 "$(raw_url scripts/harden-host.sh)" -o "$script" \
            || { log_warn "Could not download the security checks: run them later with scripts/harden-host.sh"; rm -f "$script"; return 0; }
    fi
    local args=()
    [[ $ASSUME_YES == true ]] && args+=(--yes)
    [[ $MODE == lan ]] && args+=(--lan)
    # Its own steps and summary; a weak point is reported, never fatal
    trap - ERR
    bash "$script" "${args[@]}" < /dev/tty || true
    trap 'log_error "Installation stopped (line $LINENO). Log: $LOG_FILE"' ERR
    rm -f "$script"
}

# https://github.com/owner/name(.git) → raw file URL on the default branch
raw_url() {
    local repo=${REPO_URL%.git}
    repo=${repo#https://github.com/}
    echo "https://raw.githubusercontent.com/${repo}/main/$1"
}

# =============================================================================
# 5. GET OWNROOT
# =============================================================================
latest_tag() {
    git -C "$INSTALL_DIR" tag --list 'v*' --sort=-v:refname | head -n 1
}

setup_repository() {
    step "Getting ownroot"

    if [[ -d "$INSTALL_DIR/.git" ]]; then
        if [[ -n "$(git -C "$INSTALL_DIR" status --porcelain --untracked-files=no)" ]]; then
            log_warn "Files were changed in $INSTALL_DIR: kept as they are, no update"
        else
            run "Looking for the latest release" git -C "$INSTALL_DIR" fetch --tags --quiet
            local tag
            tag=$(latest_tag)
            if [[ -n $tag ]]; then
                run "Moving to $tag" git -C "$INSTALL_DIR" -c advice.detachedHead=false checkout --quiet "$tag"
            else
                run "Updating" git -C "$INSTALL_DIR" pull --ff-only --quiet
            fi
        fi
    elif [[ -d $INSTALL_DIR && -n "$(ls -A "$INSTALL_DIR")" ]]; then
        die "$INSTALL_DIR exists and is not an ownroot clone: choose another --dir or empty it"
    else
        run "Downloading ownroot" git clone --quiet "$REPO_URL" "$INSTALL_DIR"
        local tag
        tag=$(latest_tag)
        if [[ -n $tag ]]; then
            run "Using release $tag" git -C "$INSTALL_DIR" -c advice.detachedHead=false checkout --quiet "$tag"
        fi
    fi
    log_info "Version: $(git -C "$INSTALL_DIR" describe --tags --always)"
}

# =============================================================================
# 6. CONFIGURE
# =============================================================================
free_port_53() {
    mkdir -p /etc/systemd/resolved.conf.d
    printf '# Written by ownroot (scripts/install.sh): port 53 is for Unbound\n[Resolve]\nDNSStubListener=no\n' \
        > /etc/systemd/resolved.conf.d/ownroot.conf
    # Without the stub, /etc/resolv.conf must list the real upstream servers
    if [[ -e /run/systemd/resolve/resolv.conf ]]; then
        ln -sf /run/systemd/resolve/resolv.conf /etc/resolv.conf
    fi
    systemctl restart systemd-resolved
}

configure() {
    step "Configuring"

    cd "$INSTALL_DIR"
    if [[ -f .env ]]; then
        log_success "Keeping .env"
    else
        if [[ $MODE == public ]]; then
            run "Writing .env with fresh secrets" scripts/init.sh public "$DOMAIN"
        else
            run "Writing .env with fresh secrets" scripts/init.sh lan
        fi
        CREATED_ENV=true
    fi

    # The update banner shows this command
    if ! grep -q '^NUXT_UPDATE_COMMAND=' .env; then
        echo "NUXT_UPDATE_COMMAND=sudo $INSTALL_DIR/scripts/update.sh" >> .env
        log_success "Update command: sudo $INSTALL_DIR/scripts/update.sh"
    fi

    if [[ ${FREE_PORT_53:-false} == true ]]; then
        run "Turning off the systemd-resolved listener on port 53" free_port_53
    fi
}

# =============================================================================
# 7. START
# =============================================================================
app_status() {
    docker compose ps app --format '{{.Health}}' 2> /dev/null || true
}

start_services() {
    step "Building and starting ownroot"

    cd "$INSTALL_DIR"
    run "Building and starting (about 3 minutes the first time)" docker compose up -d --build --remove-orphans
    local i
    for ((i = 0; i < 60; i++)); do
        [[ $(app_status) == healthy ]] && break
        sleep 2
    done
    if [[ $(app_status) == healthy ]]; then
        log_success "ownroot is running"
    else
        log_warn "The app is not healthy yet. Look at: ${CYAN}cd $INSTALL_DIR && docker compose logs app${NC}"
    fi
    docker image prune -f > /dev/null 2>&1 || true
}

# Whether the first-run wizard is still open, asked to the app itself
setup_needed() {
    docker compose exec -T app wget -qO- http://127.0.0.1:3000/api/auth/me 2> /dev/null \
        | grep -q '"setupNeeded":true'
}

print_summary() {
    cd "$INSTALL_DIR"
    local url code
    if [[ $MODE == public ]]; then
        url="https://$DOMAIN"
    else
        url="http://$(hostname -I 2> /dev/null | awk '{print $1}'):3000"
    fi
    echo ""
    echo -e "  ${GREEN}${BOLD}✓ ownroot is installed${NC}"
    echo ""
    if setup_needed; then
        code=$(env_value NUXT_SETUP_CODE)
        if [[ -n $code ]]; then
            echo -e "  Open this link to choose how you sign in (it works once):"
            echo -e "    ${CYAN}${url}/setup#code=${code}${NC}"
        else
            echo -e "  Open ${CYAN}${url}${NC} and enter the setup code from:"
            echo -e "    ${CYAN}cd $INSTALL_DIR && docker compose logs app | grep \"setup code\"${NC}"
        fi
        [[ $MODE == public ]] && log_info "Do it now: until then, whoever opens the page first with the code can set it up."
    else
        echo -e "  Dashboard: ${CYAN}${url}${NC}"
    fi
    echo ""
    echo -e "  Update later:     ${CYAN}sudo $INSTALL_DIR/scripts/update.sh${NC}"
    echo -e "  Security checks:  ${CYAN}sudo $INSTALL_DIR/scripts/harden-host.sh${NC}"
    echo -e "  Log of this run:  ${LOG_FILE}"
    echo ""
}

usage() {
    cat << EOF
ownroot installer

Usage: sudo bash install.sh [options]

Options:
  --mode public|lan  public: a VPS with a domain name (HTTPS, per-device DNS
                     over HTTPS). lan: a machine at home (DNS on port 53).
  --domain NAME      Domain pointing at this server (public mode)
  --dir PATH         Install directory (default: /opt/ownroot)
  -y, --yes          No questions: defaults everywhere, and only the
                     security fixes that cannot lock you out
  --no-harden        Skip the security checks
  -h, --help         Show this help

Run it again at any time: the install keeps its .env and data and moves to
the latest release.
EOF
}

main() {
    while [[ $# -gt 0 ]]; do
        case $1 in
            --mode) MODE=${2:-}; shift ;;
            --domain) DOMAIN=${2:-}; shift ;;
            --dir) INSTALL_DIR=${2:-}; shift ;;
            -y | --yes) ASSUME_YES=true ;;
            --no-harden) HARDEN=false ;;
            -h | --help) usage; exit 0 ;;
            *) usage; exit 1 ;;
        esac
        shift
    done
    [[ -n $INSTALL_DIR ]] || die "--dir needs a path"
    # No terminal to ask on (curl | bash): same as --yes
    [[ -t 0 ]] || [[ -r /dev/tty ]] || ASSUME_YES=true

    # Started from inside a clone: install there
    local here
    here=$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." 2> /dev/null && pwd || true)
    if [[ -n $here && -f "$here/compose.yaml" && -f "$here/scripts/harden-host.sh" ]]; then
        RUNNING_FROM_REPO=$here
        INSTALL_DIR=$here
    fi

    echo ""
    echo -e "  ${GREEN}${BOLD}ownroot${NC} ${DIM}· your own DNS resolver${NC}"

    preflight_checks
    ask_configuration
    check_dns
    check_ports
    confirm_plan
    install_dependencies
    harden_host
    setup_repository
    configure
    start_services
    print_summary
}

main "$@"
