import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { CodePointLength } from '../../common/code-point-length';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const noNull = /^[^\0]*$/;
const validTitleCharacters = /^(?:[^\0\p{Cf}]|[\u200c\u200d])*$/u;
const hasVisibleCharacter = /[^\s\p{Cf}]/u;

export class CapsuleTitleDto {
  @Transform(({ value }) => typeof value === 'string' && validTitleCharacters.test(value) ? value.trim() : value)
  @IsString() @CodePointLength(1, 120) @Matches(validTitleCharacters) @Matches(hasVisibleCharacter)
  title!: string;
}
export class CreateCapsuleDto extends CapsuleTitleDto {}
export class RenameCapsuleDto extends CapsuleTitleDto {}

export const capsuleSorts = ['updatedAt:desc', 'updatedAt:asc', 'createdAt:desc', 'createdAt:asc', 'title:asc', 'title:desc'] as const;
export const capsuleScopes = ['all', 'owned', 'shared'] as const;
export const capsuleStatuses = ['DRAFT', 'SEALED', 'UNLOCKED'] as const;

export class ListCapsulesQuery {
  @IsOptional() @IsIn(capsuleScopes)
  scope: (typeof capsuleScopes)[number] = 'all';

  @IsOptional() @IsIn(capsuleStatuses)
  status?: (typeof capsuleStatuses)[number];

  @Transform(trim)
  @IsOptional() @IsString() @MaxLength(120) @Matches(noNull)
  search?: string;

  @IsOptional() @IsIn(capsuleSorts)
  sort: (typeof capsuleSorts)[number] = 'updatedAt:desc';

  @Type(() => Number)
  @IsOptional() @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER)
  page = 1;

  @Type(() => Number)
  @IsOptional() @IsInt() @Min(1) @Max(50)
  limit = 12;
}
