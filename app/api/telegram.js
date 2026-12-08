import { telegramWebhook } from '../server/game-http.js';
import { runtime } from '../server/runtime.js';

export default { fetch:request => telegramWebhook(request,runtime) };
