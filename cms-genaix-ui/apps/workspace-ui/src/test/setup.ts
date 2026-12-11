import { afterAll } from 'vitest';

import { untilEditorsDestroyed } from './untilEditorsDestroyed';

import '@shared/test/setup';
// The Workspace's keys, added to the shared i18n instance.
import '@/i18n';

// Testing Library unmounts after each test, and Tiptap destroys an unmounted editor only on a timer, which reads the
// global `document`. After a file's last test that timer must run before the test environment, and `document`, is
// gone, else it fails as "document is not defined".
afterAll(untilEditorsDestroyed);
