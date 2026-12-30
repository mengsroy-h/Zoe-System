/** 🔬 ទូរស័ព្ទពីរបិទ ឬបើកបញ្ជីតែមួយ ក្នុងពេលអ៊ីនធឺណិតដាច់ (`helpers/shop-toggles.ts`)។ */
import { describe } from 'vitest';
import { toggles } from './helpers/shop-toggles';

describe.each(['firebase', 'supabase'] as const)('%s', (backend) => toggles(backend));
