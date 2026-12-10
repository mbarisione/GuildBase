import { AppError } from "../../../shared/domain/app-error.ts";

export interface TokenShape {
  readonly access_type: string;
  readonly expires_type: string;
  readonly error_present: boolean;
}

export interface BattleNetErrorDetails {
  readonly upstreamStatus?: number;
  readonly reason?: string;
  readonly exceptionType?: string;
  readonly tokenShape?: TokenShape;
}

export class BattleNetError extends AppError {
  readonly upstreamStatus: number | undefined;
  readonly reason: string | undefined;
  readonly exceptionType: string | undefined;
  readonly tokenShape: TokenShape | undefined;

  constructor(status: number, message: string, details: BattleNetErrorDetails = {}) {
    super(status, message);
    this.upstreamStatus = details.upstreamStatus;
    this.reason = details.reason;
    this.exceptionType = details.exceptionType;
    this.tokenShape = details.tokenShape;
  }
}
