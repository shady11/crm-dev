import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

/** The survey's result for a sold unit; see DealHandoverService.remeasure. */
export class RemeasureDealDto {
  /** The unit's real area, m², from the survey act. */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  actualArea: number;

  /**
   * Price per m² the difference is settled at. Defaults to the contract's:
   * sale price over the area it was priced on.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  pricePerSqm?: number;

  /** The day of the survey act. */
  @IsDateString()
  measuredAt: string;

  /**
   * When a surcharge falls due. Needed when the deal pays by schedule: the
   * surcharge becomes one more installment on that day.
   */
  @IsOptional()
  @IsDateString()
  surchargeDueDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}
