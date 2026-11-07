// Empty implementations for services excluded from the prototype
// (real ads, real purchases, cloud save). They keep the call sites in place.

import type { AdResult, IAdsService, ICloudSaveService, IPurchaseService, PurchaseResult } from './interfaces';

export class StubAdsService implements IAdsService {
  readonly available = false;
  async showRewarded(_placement: string): Promise<AdResult> {
    return { rewarded: false };
  }
}

export class StubPurchaseService implements IPurchaseService {
  readonly available = false;
  async purchase(productId: string): Promise<PurchaseResult> {
    return { success: false, productId };
  }
  async restore(): Promise<PurchaseResult[]> {
    return [];
  }
}

export class StubCloudSaveService implements ICloudSaveService {
  readonly available = false;
  async push(_data: unknown): Promise<void> {}
  async pull(): Promise<unknown | null> {
    return null;
  }
}
