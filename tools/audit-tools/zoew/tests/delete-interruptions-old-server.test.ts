/** 🔬 ដូច `delete-interruptions-supabase` តែ Server មិនទាន់មាន migration A1072 ➜ App ធ្វើពីរជំហាន។ */
import { interruptions } from './helpers/shop-interruptions';

interruptions('delete', 'supabase', true);
