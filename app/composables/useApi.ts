import type { FetchError } from 'ofetch'

type Method = 'GET' | 'POST' | 'DELETE'

/** Reads the message the API sent with a failed request. */
export function errorMessage(error: unknown): string {
  const data = (error as FetchError<{ message?: string }>).data
  return data?.message ?? 'Something went wrong. Try again.'
}

/** Calls the dashboard API; a 401 sends the user back to the sign-in page. */
export function useApi() {
  return async function api<T>(path: string, options: { method?: Method, body?: Record<string, unknown> } = {}): Promise<T> {
    try {
      return await $fetch<T>(path, { method: options.method ?? 'GET', body: options.body })
    }
    catch (error) {
      if ((error as FetchError).statusCode === 401 && useRoute().path !== '/login') await navigateTo('/login')
      throw error
    }
  }
}
