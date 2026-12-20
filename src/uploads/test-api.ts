import type { Hono } from 'hono'
import { fileRoutesApp } from '../app/file-routes'

export const uploadsApi = {
  request: (...args: Parameters<Hono<{ Bindings: Env }>['request']>) =>
    fileRoutesApp('/api/uploads').request(...args),
}

export const deckUploadsApi = {
  request: (...args: Parameters<Hono<{ Bindings: Env }>['request']>) =>
    fileRoutesApp('/api/slides').request(...args),
}
