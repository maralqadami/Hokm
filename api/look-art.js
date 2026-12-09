import { lookArtApi } from '../server/console-vercel.js';
import { runtime } from '../server/runtime.js';
export default { fetch:request=>lookArtApi(request,runtime) };
