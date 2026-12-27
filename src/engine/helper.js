import { help } from './pool.js';
onmessage = e => help(e.data, () => postMessage('ready'));
