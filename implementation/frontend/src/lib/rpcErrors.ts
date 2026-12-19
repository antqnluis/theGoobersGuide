/** The database error message (a snake_case code for our RPCs), or '' when there is none. */
export function readErrorMessage(error: unknown) {
  return error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
    ? error.message
    : ''
}

/** True when the database error carries one of these codes. */
export function hasErrorCode(error: unknown, ...codes: string[]) {
  return codes.includes(readErrorMessage(error))
}

type ErrorCopy = (error: unknown, fallback: string) => string

/**
 * Builds a feature's safe-copy function from its code → message table. A code the table doesn't
 * know goes to `otherwise` (another feature's copy), or else gets the caller's fallback.
 */
export function errorCopy(table: Record<string, string>, otherwise?: ErrorCopy): ErrorCopy {
  return (error, fallback) => {
    const message = readErrorMessage(error)
    if (Object.hasOwn(table, message)) return table[message]
    return otherwise ? otherwise(error, fallback) : fallback
  }
}

/** A save that matched no row because the record changed since it was read; carries the latest. */
export class ConflictError<T> extends Error {
  readonly latest: T

  constructor(code: string, latest: T) {
    super(code)
    this.name = 'ConflictError'
    this.latest = latest
  }
}
