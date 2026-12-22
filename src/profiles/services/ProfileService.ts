import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { supabase, supabaseAdmin } from '../../supabase/supabase-client';
import { User } from '../models/ProfileModel';
import { Database } from '../../types/supabase';

type ProfileInsert = Database['public']['Tables']['profiles']['Insert'];
type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];

@Injectable()
export class UserService {
  async getAllUsers(): Promise<User[]> {
    const { data, error } = await supabase.from('profiles').select(`
        *,
        devices(*)
      `);

    if (error) {
      throw new Error(`Error fetching users: ${error.message}`);
    }

    return data as unknown as User[];
  }

  async getUserById(id: string): Promise<User> {
    const { data, error } = await supabase
      .from('profiles')
      .select(
        `
        *,
        devices(*)
      `,
      )
      .eq('id', id)
      .single();

    if (error || !data) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    return data as unknown as User;
  }

  async getUserByEmail(email: string): Promise<User> {
    const { data, error } = await supabase
      .from('profiles')
      .select(
        `
        *,
        devices(*)
      `,
      )
      .eq('email', email)
      .single();

    if (error || !data) {
      throw new NotFoundException(`User with email ${email} not found`);
    }

    return data as unknown as User;
  }
  async createUser(userData: Partial<User>): Promise<User> {
    // Check if email already exists
    if (userData.email) {
      const { data: existingUser } = await supabase
        .from('profiles')
        .select('id')
        .eq('email', userData.email)
        .single();

      if (existingUser) {
        throw new ConflictException('Email already exists');
      }
    }

    if (!userData.id || !userData.full_name || !userData.email) {
      throw new Error('Missing required fields: id, full_name, email');
    }

    const insertData: ProfileInsert = {
      id: userData.id,
      full_name: userData.full_name,
      email: userData.email,
      avatar_url: userData.avatar_url || null,
      role: userData.role || 'USER',
    };

    const { data, error } = await supabase
      .from('profiles')
      .insert(insertData)
      .select()
      .single();

    if (error) {
      throw new Error(`Error creating user: ${error.message}`);
    }

    return this.getUserById(data.id);
  }
  async updateUser(id: string, userData: Partial<User>): Promise<User> {
    const updateData: ProfileUpdate = {};

    if (userData.full_name) updateData.full_name = userData.full_name;
    if (userData.email) updateData.email = userData.email;
    if (userData.avatar_url !== undefined)
      updateData.avatar_url = userData.avatar_url;
    if (userData.role) updateData.role = userData.role;

    const { error } = await supabase
      .from('profiles')
      .update(updateData)
      .eq('id', id);

    if (error) {
      throw new Error(`Error updating user: ${error.message}`);
    }

    return await this.getUserById(id);
  }

  /**
   * Borrado REAL de la cuenta (derecho de supresión). Eliminar al usuario de Supabase Auth
   * dispara el borrado en cascada de su perfil y de todo lo que cuelga de él
   * (ubicaciones, dispositivos, sensores, eventos, registros de IA...).
   */
  async deleteUser(id: string): Promise<void> {
    const { error: authError } = await supabaseAdmin.auth.admin.deleteUser(id);

    if (authError) {
      // Perfil huérfano (sin cuenta de acceso): se limpia la fila directamente
      const { data: orphan } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', id)
        .maybeSingle();
      if (!orphan) {
        throw new NotFoundException(`User with ID ${id} not found`);
      }
      const { error } = await supabase.from('profiles').delete().eq('id', id);
      if (error) {
        throw new Error(`Error deleting user: ${error.message}`);
      }
    }
  }

  /** Portabilidad: todos los datos personales del usuario en un solo JSON. */
  async exportUserData(id: string): Promise<Record<string, unknown>> {
    const byUser = async (
      table:
        | 'devices'
        | 'locations'
        | 'sensors'
        | 'proximity_events'
        | 'household_members'
        | 'ai_inference_logs'
        | 'user_feedback_loops'
        | 'profiles',
      column: string,
    ): Promise<unknown[]> => {
      const { data, error } = (await supabase
        .from(table)
        .select('*')
        .eq(column as 'id', id)) as {
        data: unknown[] | null;
        error: { message: string } | null;
      };
      if (error) {
        throw new Error(`Error exporting ${table}: ${error.message}`);
      }
      return data ?? [];
    };

    const profile = await byUser('profiles', 'id');
    if (profile.length === 0) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    const [
      devices,
      locations,
      sensors,
      proximityEvents,
      aiInferenceLogs,
      feedback,
      households,
    ] = await Promise.all([
      byUser('devices', 'profile_id'),
      byUser('locations', 'profile_id'),
      byUser('sensors', 'user_id'),
      byUser('proximity_events', 'user_id'),
      byUser('ai_inference_logs', 'user_id'),
      byUser('user_feedback_loops', 'user_id'),
      byUser('household_members', 'profile_id'),
    ]);

    return {
      exported_at: new Date().toISOString(),
      profile: profile[0],
      devices,
      locations,
      sensors,
      proximity_events: proximityEvents,
      ai_inference_logs: aiInferenceLogs,
      ai_feedback: feedback,
      household_memberships: households,
    };
  }
}
