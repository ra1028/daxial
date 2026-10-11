/**
 * The firmware half of a custom subsystem, for the fake keyboard: one encoded
 * request in, one encoded response out, plus unsolicited notifications.
 */
export interface FakeSubsystem {
  identifier: string
  handle(payload: Uint8Array, notify: (payload: Uint8Array) => void): Uint8Array
}
