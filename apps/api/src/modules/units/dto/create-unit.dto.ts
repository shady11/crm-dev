import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsUUID,
  Max,
  MaxLength,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  UnitFinishing,
  UnitStatus,
  UnitType,
  UnitView,
} from '@/generated/prisma/enums';

export class CreateUnitDto {
  @IsString()
  @MinLength(1)
  number!: string;

  @IsOptional()
  @IsEnum(UnitType)
  type?: UnitType;

  @IsOptional()
  @IsEnum(UnitStatus)
  status?: UnitStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  rooms?: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  area!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price!: number;

  // The unit card's details. null clears a value on update.
  @IsOptional()
  @IsEnum(UnitFinishing)
  finishing?: UnitFinishing | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(6)
  @IsEnum(UnitView, { each: true })
  views?: UnitView[];

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(20)
  ceilingHeight?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  balconyArea?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  cadastralNumber?: string | null;

  // A layout of the unit's own project.
  @IsOptional()
  @IsUUID()
  layoutId?: string | null;
}
