import type { KeyboardModel } from '../device/model'
import type { FakeSubsystem } from './fake'
import { createFakeRip } from './rip-fake'
import { createFakeRsr } from './rsr-fake'

export type { FakeSubsystem } from './fake'

/** The subsystems a fake keyboard seeded from `seed` carries unless told otherwise. */
export function defaultFakeSubsystems(seed: KeyboardModel): FakeSubsystem[] {
  return [...(seed.encoders ? [createFakeRsr(seed.encoders)] : []), createFakeRip()]
}
