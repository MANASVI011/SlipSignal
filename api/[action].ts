// A single same-origin Node function; no SQLite, filesystem sessions or demo fallback here.
import { online } from '../server/hosted.ts'
export default online()
