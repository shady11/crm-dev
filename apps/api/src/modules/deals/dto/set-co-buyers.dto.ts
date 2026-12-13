import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export const MAX_CO_BUYERS = 4;

export class CoBuyerDto {
  @IsUUID()
  clientId: string;

  /** Ownership share, %; all co-buyers have one or none does. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(99.99)
  sharePercent?: number | null;
}

/** The deal's co-buyers, in order, replacing whatever it had. */
export class SetCoBuyersDto {
  @IsArray()
  @ArrayMaxSize(MAX_CO_BUYERS)
  @ValidateNested({ each: true })
  @Type(() => CoBuyerDto)
  coBuyers: CoBuyerDto[];
}
