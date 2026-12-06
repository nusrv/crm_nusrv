import { IsEmail, IsOptional, IsString, MinLength, MaxLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(2048)
  captchaToken?: string;

  @IsOptional() @IsString() @MaxLength(32)
  mfaCode?: string;

  @IsOptional() @IsString() @MinLength(12) @MaxLength(128)
  newPassword?: string;
}
