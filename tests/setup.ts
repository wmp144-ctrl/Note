import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';

const envLocal = path.resolve('.env.local');
if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal });
dotenv.config();
process.env.STORAGE_LOCAL_DIR = path.resolve('data/test-uploads');
