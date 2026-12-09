import { consoleApi } from '../server/console-vercel.js';
import { runtime } from '../server/runtime.js';
export default { fetch:request=>consoleApi(request,runtime) };
