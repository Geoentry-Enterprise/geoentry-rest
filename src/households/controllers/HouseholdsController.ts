import { Controller, Post, Param, Body, Get } from '@nestjs/common';
import { HouseholdsService } from '../services/HouseholdsService';
import { InviteMemberDto } from '../dto/invite-member.dto';

@Controller('households')
export class HouseholdsController {
  constructor(private readonly householdsService: HouseholdsService) {}

  @Get('user/:userId/members')
  async getMembers(@Param('userId') userId: string) {
    return this.householdsService.getMembersByUserId(userId);
  }

  @Post(':id/members')
  async inviteMember(
    @Param('id') householdId: string,
    @Body() body: InviteMemberDto,
  ) {
    return this.householdsService.inviteMember(
      householdId,
      body.email,
      body.role ?? 'GUEST',
    );
  }
}
