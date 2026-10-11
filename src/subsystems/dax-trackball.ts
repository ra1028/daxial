import { CUSTOM_SETTINGS_IDENTIFIER } from './custom-settings'

/**
 * Owner of the trackball sensor settings in the dax firmware module. It serves no request
 * itself; its values live in the custom-settings registry under these keys.
 */
export const DAX_TRACKBALL_IDENTIFIER = 'dax_trackball'
export const DAX_TRACKBALL_CPI_KEY = 'cpi'

export const hasSensorSettings = (subsystems: string[]) =>
  subsystems.includes(DAX_TRACKBALL_IDENTIFIER) && subsystems.includes(CUSTOM_SETTINGS_IDENTIFIER)
