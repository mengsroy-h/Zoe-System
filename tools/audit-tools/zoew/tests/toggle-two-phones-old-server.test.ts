/** 🔬 ទូរស័ព្ទពីរបិទ ឬបើកបញ្ជីតែមួយ ក្នុងពេលអ៊ីនធឺណិតដាច់ (`helpers/shop-toggles.ts`) តែ Server មិនទាន់មាន migration A1072 ➜ កញ្ចប់ផ្លាស់ពីរជំហាន។ */
import { describe } from 'vitest';
import { toggles } from './helpers/shop-toggles';

describe('supabase មុន A1072', () => toggles('supabase', true));
