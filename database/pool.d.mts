import type { Pool, ClientBase } from 'pg'
export function serverPool(url?: string): Pool
export function verifyRuntime(client: ClientBase): Promise<void>
