/** On a fresh install, prints the one-time code that unlocks the first-run wizard. */
export default defineNitroPlugin(() => {
  void isSetupNeeded().then((needed) => {
    if (needed) openSetupGate()
  }).catch((error: unknown) => {
    console.error('ownroot: could not read auth.json:', error instanceof Error ? error.message : error)
  })
})
