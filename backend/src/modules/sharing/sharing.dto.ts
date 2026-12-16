import { IsAscii, IsEmail, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../common/email';

export class SharingEmailDto {
  @NormalizeEmail()
  @IsAscii() @IsEmail() @MaxLength(254)
  email!: string;
}
