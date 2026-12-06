import { IsBoolean, IsEmail, IsOptional, IsString, MinLength, MaxLength } from 'class-validator';

export class ReauthenticateDto {
  @IsString() @MinLength(1) @MaxLength(128) currentPassword!: string;
  @IsOptional() @IsString() @MaxLength(32) mfaCode?: string;
}
export class CreateStaffDto extends ReauthenticateDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(1) @MaxLength(100) displayName!: string;
}
export class StaffActiveDto extends ReauthenticateDto {
  @IsBoolean() active!: boolean;
}
export class ChangePasswordDto extends ReauthenticateDto {
  @IsString() @MinLength(12) @MaxLength(128) newPassword!: string;
}
export class ConfirmMfaDto extends ReauthenticateDto {
  @IsString() @MinLength(6) @MaxLength(6) enrollmentCode!: string;
}
