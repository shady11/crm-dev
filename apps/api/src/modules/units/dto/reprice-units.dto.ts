import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { UnitType } from '@/generated/prisma/enums';

/**
 * How the new price is worked out from the current one:
 * - PERCENT: price × (1 + value / 100); value may be negative.
 * - AMOUNT: price + value per unit.
 * - PER_SQM_DELTA: price + area × value, e.g. +5 000 per m².
 * - PER_SQM_SET: area × value, a new price per m².
 */
export const REPRICE_MODES = [
  'PERCENT',
  'AMOUNT',
  'PER_SQM_DELTA',
  'PER_SQM_SET',
] as const;
export type RepriceMode = (typeof REPRICE_MODES)[number];

/** Steps a new price can be rounded to; 0.01 keeps it to the cent. */
export const REPRICE_ROUNDING_STEPS = [0.01, 1, 10, 100, 1000] as const;

export class RepriceUnitsDto {
  // Filters. Left out, a filter matches everything in the project.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  blockIds?: string[];

  @IsOptional()
  @IsInt()
  floorFrom?: number;

  @IsOptional()
  @IsInt()
  floorTo?: number;

  @IsOptional()
  @IsArray()
  @IsEnum(UnitType, { each: true })
  types?: UnitType[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  rooms?: number[];

  // Hand-picked units, on top of the filters above.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @IsUUID('all', { each: true })
  unitIds?: string[];

  @IsIn(REPRICE_MODES)
  mode!: RepriceMode;

  @IsNumber({ maxDecimalPlaces: 2 })
  value!: number;

  @IsOptional()
  @IsIn(REPRICE_ROUNDING_STEPS)
  rounding?: number;

  // The reason, kept with each unit's price history.
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
