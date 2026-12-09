import {
    ArrayMaxSize,
    ArrayUnique,
    IsArray,
    IsBoolean,
    IsIn,
    IsInt,
    IsNumber,
    IsOptional,
    IsString,
    Max,
    MaxLength,
    Min,
    MinLength,
    ValidateIf,
} from "class-validator";
import {PartialType} from "@nestjs/mapped-types";
import {PLAN_FEATURES} from "../plan-features";

const MONEY = {maxDecimalPlaces: 2};
const MAX_PRICE = 9_999_999_999;

export class CreatePlanDto {
    @IsString()
    @MinLength(1)
    @MaxLength(100)
    name!: string;

    // null clears it.
    @IsOptional()
    @ValidateIf((_, value) => value !== null)
    @IsString()
    @MaxLength(1000)
    description?: string | null;

    @IsNumber(MONEY)
    @Min(0)
    @Max(MAX_PRICE)
    priceMonthly!: number;

    @IsNumber(MONEY)
    @Min(0)
    @Max(MAX_PRICE)
    priceYearly!: number;

    // Validated against the active currency options in the service.
    @IsOptional()
    @IsString()
    @MaxLength(8)
    currency?: string;

    // null = unlimited.
    @IsOptional()
    @ValidateIf((_, value) => value !== null)
    @IsInt()
    @Min(0)
    @Max(100_000)
    maxProjects?: number | null;

    @IsOptional()
    @ValidateIf((_, value) => value !== null)
    @IsInt()
    @Min(0)
    @Max(100_000)
    maxUsers?: number | null;

    // null = no add-on; the plan can only be upgraded.
    @IsOptional()
    @ValidateIf((_, value) => value !== null)
    @IsNumber(MONEY)
    @Min(0)
    @Max(MAX_PRICE)
    extraProjectPrice?: number | null;

    @IsOptional()
    @ValidateIf((_, value) => value !== null)
    @IsNumber(MONEY)
    @Min(0)
    @Max(MAX_PRICE)
    extraUserPrice?: number | null;

    @IsOptional()
    @IsArray()
    @ArrayUnique()
    @IsIn(PLAN_FEATURES as unknown as string[], {each: true})
    features?: string[];

    @IsOptional()
    @IsArray()
    @ArrayMaxSize(30)
    @IsString({each: true})
    @MaxLength(200, {each: true})
    highlights?: string[];

    @IsOptional()
    @IsBoolean()
    isActive?: boolean;

    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(10_000)
    sortOrder?: number;

    // New companies start on this plan for this many days. Setting it on
    // one plan clears it on the others; null = this plan offers no trial.
    @IsOptional()
    @ValidateIf((_, value) => value !== null)
    @IsInt()
    @Min(1)
    @Max(365)
    trialDays?: number | null;
}

export class UpdatePlanDto extends PartialType(CreatePlanDto) {}
