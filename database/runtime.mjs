// Server-only startup gate. No admin credentials, order data, or schema mutations.
import {pathToFileURL} from 'node:url'
import {serverPool} from './pool.mjs'
export {verifyRuntime} from './pool.mjs'

// Validate the effective login on a real connection before returning the application pool.
export async function openServerPool(url=process.env.DATABASE_URL) {
  const pool=serverPool(url)
  try {
    const client=await pool.connect()
    client.release() // serverPool already verified this session before checkout.
    return pool
  } catch {
    await pool.end()
    throw new Error('Runtime verification failed. Check endpoint, TLS and role grants.')
  }
}

async function run() {
  try {
    const pool=await openServerPool()
    await pool.end()
    console.log('SlipSignal runtime database login verified. Staff sign-in and table access not checked.')
    return 0
  } catch {
    console.error('No verified runtime login. Check server secrets and role privileges.')
    return 1
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) process.exitCode=await run()
