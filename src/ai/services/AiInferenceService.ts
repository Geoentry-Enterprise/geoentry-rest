import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { supabase } from '../../supabase/supabase-client';
import type { Json } from '../../types/supabase';
import { firstValueFrom } from 'rxjs';
import {
  AiProviderConfig,
  buildRequest,
  extractText,
  parseDecision,
  resolveProviderConfig,
} from '../aiProvider';

export interface AiContextSnapshot {
  time: string;
  isWeekend: boolean;
  userHabitsSummary: string;
  currentLocationName: string;
}

export interface AiInferenceDecision {
  confidence: number;
  actions: {
    deviceId: string;
    targetState: boolean;
    reason: string;
  }[];
}

@Injectable()
export class AiInferenceService {
  private readonly logger = new Logger(AiInferenceService.name);
  private readonly aiConfig: AiProviderConfig;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    this.aiConfig = resolveProviderConfig((key) =>
      this.configService.get<string>(key),
    );
  }

  async evaluateProximityEvent(
    userId: string,
    eventId: string,
    snapshot: AiContextSnapshot,
    availableDevices: unknown[],
  ): Promise<AiInferenceDecision | null> {
    // Fetch historical feedback corrections
    const { data: feedbacks } = await supabase
      .from('user_feedback_loops')
      .select('*')
      .eq('user_id', userId)
      .eq('feedback_action', 'MANUAL_OVERRIDE')
      .order('created_at', { ascending: false })
      .limit(5);

    let historicalCorrections = '';
    if (feedbacks && feedbacks.length > 0) {
      historicalCorrections =
        '\\n\\nHISTORIAL DE CORRECCIONES DEL USUARIO (MUY IMPORTANTE):\\n';
      feedbacks.forEach((f) => {
        const details = f.override_details as {
          sensor_name?: string;
          ai_target_state?: boolean;
          user_overridden_state?: boolean;
        } | null;
        if (details) {
          historicalCorrections += `- El usuario corrigió tu decisión previa para el sensor "${details.sensor_name}". Tú querías ${details.ai_target_state ? 'ENCENDERLO' : 'APAGARLO'} pero el usuario decidió ${details.user_overridden_state ? 'ENCENDERLO' : 'APAGARLO'}. Aprende de este error.\\n`;
        }
      });
    }

    const prompt = `
      Actúa como el cerebro domótico de GeoEntry. El usuario acaba de ingresar a la zona de proximidad (${snapshot.currentLocationName}).
      Contexto actual:
      - Hora: ${snapshot.time}
      - Es fin de semana: ${snapshot.isWeekend}
      - Hábitos actuales: ${snapshot.userHabitsSummary}${historicalCorrections}
      - Dispositivos disponibles: ${JSON.stringify(availableDevices)}

      Debes decidir qué dispositivos encender o apagar en base a estos datos.
      Retorna ÚNICAMENTE un objeto JSON con el siguiente formato:
      {
        "confidence": 0.95,
        "actions": [
          { "deviceId": "uuid-del-dispositivo", "targetState": true, "reason": "Es de noche y suele encender la luz" }
        ]
      }
    `;

    try {
      this.logger.log(
        `Solicitando inferencia (${this.aiConfig.provider}, modelo ${this.aiConfig.model})...`,
      );
      const req = buildRequest(this.aiConfig, prompt);
      const { data } = await firstValueFrom<{ data: unknown }>(
        this.httpService.post(req.url, req.body, {
          headers: req.headers,
          timeout: 30_000,
        }),
      );

      const text = extractText(this.aiConfig.provider, data);
      const aiResponse = text ? parseDecision(text) : null;
      if (!aiResponse) {
        this.logger.error(
          'La respuesta del modelo no es un JSON válido o la estructura es incorrecta',
        );
        return null;
      }

      await this.saveInferenceLog(
        userId,
        eventId,
        snapshot,
        prompt,
        aiResponse,
      );
      return aiResponse;
    } catch (error) {
      this.logger.error(
        'Error durante la inferencia de IA',
        error instanceof Error ? error.message : String(error),
      );
      return null;
    }
  }

  private async saveInferenceLog(
    userId: string,
    eventId: string,
    snapshot: AiContextSnapshot,
    rawPrompt: string,
    aiResponse: AiInferenceDecision,
  ) {
    const { error } = await supabase.from('ai_inference_logs').insert({
      user_id: userId,
      proximity_event_id: eventId,
      context_snapshot: snapshot as unknown as Json,
      ai_confidence: aiResponse.confidence,
      raw_prompt: rawPrompt,
      ai_response: aiResponse as unknown as Json,
    });

    if (error) {
      this.logger.error(
        'Fallo al guardar el log de inferencia en Supabase: ' + error.message,
      );
    }

    // 🚨 Nueva lógica de Alertas de Seguridad Centralizada 🚨
    // Si la IA tiene muy baja confianza o reporta un fallo, enviar alerta al Household Web
    if (aiResponse.confidence < 0.7) {
      try {
        // Buscar a qué Household pertenece el usuario
        const { data: householdMember } = await supabase
          .from('household_members')
          .select('household_id')
          .eq('profile_id', userId)
          .limit(1)
          .single();

        if (householdMember?.household_id) {
          // Generar alerta crítica visualizada centralmente en el Dashboard Web
          await supabase.from('alerts').insert({
            household_id: householdMember.household_id,
            title: 'Incertidumbre en IA Predictiva',
            message: `La IA de GeoEntry intentó ejecutar una rutina en ${snapshot.currentLocationName}, pero el nivel de confianza fue de solo ${(aiResponse.confidence * 100).toFixed(0)}%. Por favor, revisa tus dispositivos.`,
            severity: 'CRITICAL',
            is_read: false,
          });
        }
      } catch (alertError) {
        this.logger.error('Error insertando alerta crítica de IA:', alertError);
      }
    }
  }
}
