import { Transform } from 'class-transformer';
import { IsAscii, IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';

export function normalizeEmail(raw: string) { return raw.trim().toLowerCase(); }

export class LoginDto {
  @Transform(({ value }) => typeof value === 'string' && /^[\x00-\x7f]*$/.test(value) ? normalizeEmail(value) : value)
  @IsAscii() @IsEmail() @MaxLength(254)
  email!: string;

  @IsString() @Length(8, 128) @Matches(/\S/)
  password!: string;
}

export class RegisterDto extends LoginDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 120)
  name!: string;
}
