import { createProductionGateway } from '../src/index.js';
import { createVercelHandler } from '../src/vercel-adapter.js';

const gateway = createProductionGateway(process.env);

export default createVercelHandler(gateway);
