import { Injectable } from '@nestjs/common';

import { DealDetails, DealListItem } from './deals.types';

@Injectable()
export class DealMapper {
  toListItem(deal: DealListItem) {
    return {
      ...deal,

      listPrice: Number(deal.listPrice),
      salePrice: Number(deal.salePrice),

      discountAmount:
        deal.discountAmount == null ? null : Number(deal.discountAmount),

      discountPercent:
        deal.discountPercent == null ? null : Number(deal.discountPercent),

      deposit: deal.deposit == null ? null : Number(deal.deposit),

      requestedDiscountPercent:
        deal.requestedDiscountPercent == null
          ? null
          : Number(deal.requestedDiscountPercent),

      requestedDiscountAmount:
        deal.requestedDiscountAmount == null
          ? null
          : Number(deal.requestedDiscountAmount),

      unit: {
        ...deal.unit,

        area: Number(deal.unit.area),

        price: Number(deal.unit.price),

        pricePerSqm:
          deal.unit.pricePerSqm == null ? null : Number(deal.unit.pricePerSqm),
      },
    };
  }

  toDetails(deal: DealDetails) {
    return {
      ...this.toListItem(deal),

      coBuyers: deal.coBuyers.map((buyer) => ({
        id: buyer.id,
        order: buyer.order,
        sharePercent:
          buyer.sharePercent == null ? null : Number(buyer.sharePercent),
        client: buyer.client,
      })),

      payments: deal.payments.map((payment) => ({
        ...payment,

        amount: Number(payment.amount),
        receivedAmount:
          payment.receivedAmount == null
            ? null
            : Number(payment.receivedAmount),
        exchangeRate:
          payment.exchangeRate == null ? null : Number(payment.exchangeRate),
      })),

      paymentSchedules: deal.paymentSchedules.map((schedule) => ({
        ...schedule,

        amount: Number(schedule.amount),

        paidAmount: Number(schedule.paidAmount),
      })),

      remeasure: deal.remeasure && {
        ...deal.remeasure,
        contractArea: Number(deal.remeasure.contractArea),
        actualArea: Number(deal.remeasure.actualArea),
        pricePerSqm: Number(deal.remeasure.pricePerSqm),
        amount: Number(deal.remeasure.amount),
      },
    };
  }

  toList(deals: DealListItem[]) {
    return deals.map((deal) => this.toListItem(deal));
  }
}
