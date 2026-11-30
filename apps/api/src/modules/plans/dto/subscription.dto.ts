import {IsDateString, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf} from "class-validator";
import {BillingCycle, SubscriptionStatus} from "@/generated/prisma/client";

/** Puts a company on a plan, or changes its current subscription. */
export class UpsertSubscriptionDto {
    @IsString()
    @MaxLength(64)
    planId!: string;

    @IsOptional()
    @IsEnum(SubscriptionStatus)
    status?: SubscriptionStatus;

    @IsOptional()
    @IsEnum(BillingCycle)
    billingCycle?: BillingCycle;

    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(10_000)
    extraProjects?: number;

    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(10_000)
    extraUsers?: number;

    // null clears it.
    @IsOptional()
    @ValidateIf((_, value) => value !== null)
    @IsDateString()
    currentPeriodEnd?: string | null;

    @IsOptional()
    @ValidateIf((_, value) => value !== null)
    @IsString()
    @MaxLength(1000)
    note?: string | null;
}
