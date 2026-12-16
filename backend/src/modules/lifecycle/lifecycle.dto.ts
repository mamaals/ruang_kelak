import { IsBoolean, IsString, ValidateIf, Allow } from 'class-validator';

export class SettingsDto {
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  scheduledSealAt?: string | null;

  // The bounded recursive parser checks every node and rejects unknown fields.
  @Allow()
  policy?: unknown;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  confirmEarlyOpening?: boolean;
}
