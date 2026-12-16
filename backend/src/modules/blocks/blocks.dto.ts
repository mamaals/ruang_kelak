import { BlockType } from '@prisma/client';
import { IsEnum, IsInt, IsString, IsUUID, Matches, Min, ValidateIf } from 'class-validator';
import { CodePointLength } from '../../common/code-point-length';

export const STORY_TEXT_LIMIT = 50_000;
export const storyCharacters = /^(?:[^\0\p{Cf}]|[\u200c\u200d])*$/u;

export class CreateBlockDto {
  @IsEnum(BlockType)
  type!: BlockType;

  @ValidateIf((_, value) => value !== undefined)
  @IsString() @Matches(storyCharacters) @CodePointLength(0, STORY_TEXT_LIMIT)
  textContent?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString() @Matches(storyCharacters) @CodePointLength(0, 500)
  caption?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  mediaAssetId?: string;
}

export class EditBlockDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString() @Matches(storyCharacters) @CodePointLength(0, STORY_TEXT_LIMIT)
  textContent?: string;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString() @Matches(storyCharacters) @CodePointLength(0, 500)
  caption?: string | null;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  mediaAssetId?: string;
}

export class ReorderBlockDto {
  @IsUUID()
  blockId!: string;

  @IsInt() @Min(0)
  targetPosition!: number;
}
