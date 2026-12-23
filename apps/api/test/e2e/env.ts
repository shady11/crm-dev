import * as os from 'node:os';
import * as path from 'node:path';
import { e2eDatabaseUrl } from './test-database';

// Runs before every e2e test file (jest `setupFiles`), ahead of any import of
// AppModule. Values are set unconditionally so a developer's own .env (which
// ConfigModule also loads, but never over an existing variable) can't point
// the suite at the dev database.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = e2eDatabaseUrl();
process.env.JWT_SECRET = 'e2e-only-secret';
process.env.JWT_EXPIRES_IN = '12h';
process.env.FRONTEND_URL = 'http://localhost:4173';
process.env.MAX_SESSION_DAYS = '30';
process.env.UPLOADS_DIR = path.join(os.tmpdir(), 'crm-e2e-uploads');
// Reminders and notifications must never leave the machine.
delete process.env.SMTP_HOST;
delete process.env.WHATSAPP_ACCESS_TOKEN;
delete process.env.ANTHROPIC_API_KEY;
