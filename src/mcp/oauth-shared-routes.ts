export const now = () => Math.floor(Date.now() / 1000)

export const METADATA_CACHE = 'public, max-age=300'

export const NO_STORE = { 'Cache-Control': 'no-store' }
