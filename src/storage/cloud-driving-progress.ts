import { supabase } from '@/lib/supabase';
import { createDrivingProgressReader } from './driving-progress-reader';

export const loadOwnedDriverProgress = createDrivingProgressReader(supabase);
