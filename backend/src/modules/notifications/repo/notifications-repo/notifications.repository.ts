import type { PushToken } from "../../entities/push-token.entity";

/** Which kinds of list notification a person wants. */
export type NotificationPrefs = {
  added: boolean;
  urgent: boolean;
  due: boolean;
  /** Someone at the shop asks the home if anything is missing. */
  shopping: boolean;
  /** An item parked for later is back on the list. */
  later: boolean;
};

/** A phone to notify. Missing choices count as "wanted". */
export type Recipient = {
  token: string;
  locale: string;
  /** Android phones on 2.9.4 and later: their Firebase token. */
  fcmToken?: string | null;
} & Partial<NotificationPrefs>;

export interface INotificationsRepository {
  findByToken(token: string): Promise<PushToken | null>;
  save(token: PushToken): Promise<PushToken>;
  insert(input: {
    userId: string;
    token: string;
    locale: string;
    fcmToken: string | null;
  }): Promise<void>;
  deleteForUser(userId: string, token: string): Promise<void>;
  findRecipients(homeId: string, actorId?: string): Promise<Recipient[]>;
  deleteTokens(tokens: string[]): Promise<void>;
  /** Forgets Firebase tokens Firebase says are gone; the Expo token stays. */
  clearFcmTokens(fcmTokens: string[]): Promise<void>;
  getPrefs(userId: string): Promise<NotificationPrefs>;
  savePrefs(userId: string, patch: Partial<NotificationPrefs>): Promise<NotificationPrefs>;
}

export const NOTIFICATIONS_REPOSITORY = Symbol("NOTIFICATIONS_REPOSITORY");
