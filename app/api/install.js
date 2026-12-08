import { installPage } from '../server/install.js';
import { runtime } from '../server/runtime.js';

export default { fetch:request => installPage(request,runtime) };
