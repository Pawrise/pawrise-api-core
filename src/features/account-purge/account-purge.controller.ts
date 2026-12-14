import { Controller, Delete, HttpCode, Param, UseGuards } from '@nestjs/common';
import { AccountPurgeTokenGuard } from './account-purge-token.guard';
import { AccountPurgeService } from './account-purge.service';

/**
 * D17 : appelée par pawrise-auth pendant `DELETE /v1/me`, avant de supprimer le compte. Hors `/v1`, jamais
 * routée depuis l'extérieur (comme toutes les routes `/internal`), jeton de service obligatoire.
 * 204 (même si le compte n'avait rien ou a déjà été purgé), 409 `CHIEF_TRANSFER_REQUIRED` sans rien effacer.
 */
@Controller('internal/owners')
@UseGuards(AccountPurgeTokenGuard)
export class AccountPurgeController {
  constructor(private readonly service: AccountPurgeService) {}

  @Delete(':userId')
  @HttpCode(204)
  async purge(@Param('userId') userId: string): Promise<void> {
    await this.service.purge(userId);
  }
}
