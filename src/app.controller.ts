import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { AppService } from './app.service';
import { Public } from './auth/Public';
import { supabase } from './supabase/supabase-client';

@Public()
@ApiTags('health')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({ summary: 'Health check endpoint' })
  @ApiResponse({ status: 200, description: 'API is running' })
  getHello(): string {
    return this.appService.getHello();
  }
  @Get('health')
  @ApiOperation({ summary: 'Detailed health check' })
  @ApiResponse({ status: 200, description: 'API health status' })
  async getHealth() {
    const started = Date.now();
    const { error } = await supabase.from('profiles').select('id').limit(1);
    return {
      status: error ? 'DEGRADED' : 'OK',
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV || 'development',
      version: '1.0.0',
      database: error ? 'Supabase unreachable' : 'Supabase connected',
      dbLatencyMs: Date.now() - started,
      authEnforced: process.env.AUTH_ENFORCED === 'true',
    };
  }
}
