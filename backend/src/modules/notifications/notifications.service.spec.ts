import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { isUnregistered, readServiceAccount, shopAskFcmMessage } from "./services/fcm-sender";
import { NotificationsService, noticeCopy } from "./services/notifications.service";

const one = (name: string, urgent = false) => [{ name, urgent }];

describe("noticeCopy", () => {
  it("describes a single change", () => {
    expect(noticeCopy("en", "added", "Alex", one("Milk"))).toEqual({
      title: "New item",
      body: "Alex added Milk",
    });
    expect(noticeCopy("en", "urgent", "Alex", one("Milk", true))).toEqual({
      title: "Urgent item",
      body: "Alex marked Milk urgent",
    });
    expect(noticeCopy("ar", "added", "أحمد", one("حليب", true)).title).toBe("عنصر عاجل");
    expect(noticeCopy("en", "due", "", one("Milk"))).toEqual({
      title: "Back on the list",
      body: "Milk is due",
    });
    expect(noticeCopy("ar", "due", "", one("حليب"))).toEqual({
      title: "عاد إلى القائمة",
      body: "حان موعد حليب",
    });
  });

  it("groups several changes into one message", () => {
    const items = ["Milk", "Eggs", "Bread", "Rice", "Tea"].map((name) => ({ name, urgent: false }));
    expect(noticeCopy("en", "added", "Alex", items)).toEqual({
      title: "New items",
      body: "Alex added 5 items: Milk, Eggs, Bread and 2 more",
    });
    expect(noticeCopy("en", "urgent", "Alex", items.slice(0, 2)).body).toBe(
      "Alex marked 2 items urgent: Milk, Eggs",
    );
    expect(noticeCopy("en", "due", "", items.slice(0, 3)).body).toBe("3 items are due: Milk, Eggs, Bread");
    expect(noticeCopy("ar", "added", "أحمد", items.slice(0, 2)).body).toBe("أحمد أضاف عنصرين: Milk، Eggs");
  });
});

describe("NotificationsService", () => {
  const repo = {
    findByToken: jest.fn<(token: string) => Promise<unknown>>(),
    save: jest.fn<(token: unknown) => Promise<unknown>>(),
    insert: jest.fn<(input: unknown) => Promise<void>>(),
    deleteForUser: jest.fn<(userId: string, token: string) => Promise<void>>(),
    findRecipients: jest.fn<(homeId: string, actorId?: string) => Promise<{ token: string; locale: string }[]>>(),
    deleteTokens: jest.fn<(tokens: string[]) => Promise<void>>(),
    clearFcmTokens: jest.fn<(tokens: string[]) => Promise<void>>(),
  };
  const fcm = {
    enabled: false,
    send: jest.fn<(message: ReturnType<typeof shopAskFcmMessage>) => Promise<string>>(),
  };
  const fetchMock = jest.fn<typeof fetch>();
  let service: NotificationsService;

  const ok = (body: unknown) =>
    ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
  const sentMessages = (call = 0) =>
    JSON.parse(String(fetchMock.mock.calls[call]?.[1]?.body)) as {
      to: string;
      body: string;
      data: { listId: string | null; count: number };
    }[];

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock as typeof fetch;
    fcm.enabled = false;
    service = new NotificationsService(repo as never, fcm as never);
    repo.findRecipients.mockResolvedValue([
      { token: "ExponentPushToken[a]", locale: "en" },
      { token: "ExponentPushToken[b]", locale: "ar" },
    ]);
    fetchMock.mockResolvedValue(ok({ data: [{ status: "ok", id: "t1" }, { status: "ok", id: "t2" }] }));
  });

  afterEach(async () => {
    await service.onModuleDestroy();
  });

  it("does not block the caller and groups quick changes by the same person", async () => {
    const result = service.notifyItemAdded({
      homeId: "h1",
      actorId: "u1",
      actorName: "Alex",
      itemName: "Milk",
      urgent: false,
      listId: "l1",
    });
    expect(result).toBeUndefined();
    service.notifyItemAdded({ homeId: "h1", actorId: "u1", actorName: "Alex", itemName: "Eggs", urgent: false, listId: "l1" });
    expect(fetchMock).not.toHaveBeenCalled();

    await service.flushPending();

    expect(repo.findRecipients).toHaveBeenCalledWith("h1", "u1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const messages = sentMessages();
    expect(messages).toHaveLength(2);
    expect(messages[0].body).toBe("Alex added 2 items: Milk, Eggs");
    expect(messages[0].data).toMatchObject({ listId: "l1", count: 2 });
  });

  it("keeps different people and kinds apart", async () => {
    service.notifyItemAdded({ homeId: "h1", actorId: "u1", actorName: "Alex", itemName: "Milk", urgent: false });
    service.notifyItemAdded({ homeId: "h1", actorId: "u2", actorName: "Sam", itemName: "Eggs", urgent: false });
    service.notifyItemUrgent({ homeId: "h1", actorId: "u1", actorName: "Alex", itemName: "Tea" });

    await service.flushPending();

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("sends each person only the kinds of notification they chose", async () => {
    repo.findRecipients.mockResolvedValue([
      { token: "ExponentPushToken[all]", locale: "en" },
      { token: "ExponentPushToken[urgent-only]", locale: "en", added: false, urgent: true, due: true },
      { token: "ExponentPushToken[none]", locale: "en", added: false, urgent: false, due: false },
    ] as never);
    service.notifyItemAdded({ homeId: "h1", actorId: "u1", actorName: "Alex", itemName: "Milk", urgent: false });
    service.notifyItemAdded({ homeId: "h1", actorId: "u1", actorName: "Alex", itemName: "Tea", urgent: true });

    await service.flushPending();

    const messages = sentMessages();
    expect(messages.map((message) => message.to)).toEqual([
      "ExponentPushToken[all]",
      "ExponentPushToken[urgent-only]",
    ]);
    expect(messages[0].body).toBe("Alex added 2 items: Milk, Tea");
    // Only the urgent item reaches the person who turned "new items" off.
    expect(messages[1].body).toBe("Alex added Tea and marked it urgent");
    expect(messages[1].data.count).toBe(1);
  });

  it("sends nothing when nobody wants that kind", async () => {
    repo.findRecipients.mockResolvedValue([
      { token: "ExponentPushToken[a]", locale: "en", due: false },
    ] as never);
    service.notifyPinDue({ homeId: "h1", itemName: "Milk" });

    await service.flushPending();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops tokens Expo reports as unregistered, in tickets and in receipts", async () => {
    fetchMock.mockResolvedValueOnce(
      ok({
        data: [
          { status: "error", details: { error: "DeviceNotRegistered" } },
          { status: "ok", id: "t2" },
        ],
      }),
    );
    service.notifyPinDue({ homeId: "h1", itemName: "Milk" });
    await service.flushPending();
    expect(repo.findRecipients).toHaveBeenCalledWith("h1", undefined);
    expect(repo.deleteTokens).toHaveBeenCalledWith(["ExponentPushToken[a]"]);

    fetchMock.mockResolvedValueOnce(
      ok({ data: { t2: { status: "error", details: { error: "DeviceNotRegistered" } } } }),
    );
    await service.checkReceipts([{ id: "t2", token: "ExponentPushToken[b]" }]);
    expect(repo.deleteTokens).toHaveBeenLastCalledWith(["ExponentPushToken[b]"]);
  });

  it("survives a failing push service", async () => {
    fetchMock.mockRejectedValueOnce(new Error("timeout"));
    service.notifyItemUrgent({ homeId: "h1", actorId: "u1", actorName: "Alex", itemName: "Tea" });
    await expect(service.flushPending()).resolves.toBeUndefined();
  });

  it("re-sends per project when tokens from different Expo projects are mixed", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () =>
        JSON.stringify({
          errors: [
            {
              code: "PUSH_TOO_MANY_EXPERIENCE_IDS",
              message: "mixed",
              details: {
                "@me/app": ["ExponentPushToken[a]"],
                "@anonymous/old": ["ExponentPushToken[b]"],
              },
            },
          ],
        }),
    } as unknown as Response);
    fetchMock.mockResolvedValue(ok({ data: [{ status: "ok", id: "t1" }] }));
    service.notifyItemAdded({ homeId: "h1", actorId: "u1", actorName: "Alex", itemName: "Milk", urgent: false });
    await service.flushPending();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sentMessages(1).map((message) => message.to)).toEqual(["ExponentPushToken[a]"]);
    expect(sentMessages(2).map((message) => message.to)).toEqual(["ExponentPushToken[b]"]);
  });

  it("removes the old token when the phone's token rotates", async () => {
    repo.findByToken.mockResolvedValue(null);
    await service.register("u1", "ExponentPushToken[new]", "en", "ExponentPushToken[old]");
    expect(repo.deleteForUser).toHaveBeenCalledWith("u1", "ExponentPushToken[old]");
    expect(repo.insert).toHaveBeenCalledWith({
      userId: "u1",
      token: "ExponentPushToken[new]",
      locale: "en",
      fcmToken: null,
    });
  });

  it("keeps the phone's Firebase token, and forgets it when the phone sends none", async () => {
    repo.findByToken.mockResolvedValueOnce(null);
    await service.register("u1", "ExponentPushToken[a]", "en", undefined, "fcm-a");
    expect(repo.insert).toHaveBeenCalledWith(
      expect.objectContaining({ token: "ExponentPushToken[a]", fcmToken: "fcm-a" }),
    );

    const existing = { userId: "u1", token: "ExponentPushToken[a]", locale: "en", fcmToken: "fcm-a" };
    repo.findByToken.mockResolvedValueOnce(existing);
    await service.register("u1", "ExponentPushToken[a]", "ar");
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ locale: "ar", fcmToken: null }));
  });

  describe("Anything missing?", () => {
    const ask = { homeId: "h1", actorId: "u1", actorName: "Ahmad", listId: "l1", askId: "a1" };

    beforeEach(() => {
      repo.findRecipients.mockResolvedValue([
        { token: "ExponentPushToken[a]", locale: "en", fcmToken: "fcm-a" } as never,
        { token: "ExponentPushToken[b]", locale: "ar" },
      ]);
    });

    it("sends Android 2.9.4+ phones straight to Firebase, the rest through Expo", async () => {
      fcm.enabled = true;
      fcm.send.mockResolvedValue("sent");
      service.notifyShopAsk(ask);
      await service.flushPending();

      expect(fcm.send).toHaveBeenCalledTimes(1);
      const message = fcm.send.mock.calls[0]![0];
      expect(message.token).toBe("fcm-a");
      expect(message.android.priority).toBe("HIGH");
      expect(message.data).toMatchObject({
        title: "Ahmad is at the shop",
        message: "Need anything? Add it before they pay.",
        categoryId: "shopAsk",
        channelId: "list-updates",
      });
      expect(JSON.parse(message.data.body)).toEqual({
        type: "shop_ask",
        homeId: "h1",
        listId: "l1",
        askId: "a1",
        direct: true,
      });
      // Every value in a Firebase data message must be a string.
      expect(Object.values(message.data).every((value) => typeof value === "string")).toBe(true);

      expect(sentMessages().map((entry) => entry.to)).toEqual(["ExponentPushToken[b]"]);
    });

    it("falls back to Expo when Firebase fails, and forgets a token Firebase says is gone", async () => {
      fcm.enabled = true;
      fcm.send.mockResolvedValueOnce("unregistered");
      service.notifyShopAsk(ask);
      await service.flushPending();
      expect(repo.clearFcmTokens).toHaveBeenCalledWith(["fcm-a"]);
      const allSent = () =>
        fetchMock.mock.calls.flatMap((_, index) => sentMessages(index).map((entry) => entry.to)).sort();
      expect(allSent()).toEqual(["ExponentPushToken[a]", "ExponentPushToken[b]"]);

      fetchMock.mockClear();
      fcm.send.mockResolvedValueOnce("failed");
      service.notifyShopAsk(ask);
      await service.flushPending();
      expect(repo.clearFcmTokens).toHaveBeenCalledTimes(1);
      expect(allSent()).toEqual(["ExponentPushToken[a]", "ExponentPushToken[b]"]);
    });

    it("doesn't hold up the Expo phones while Firebase is slow", async () => {
      fcm.enabled = true;
      let finishFirebase: (value: string) => void = () => undefined;
      fcm.send.mockReturnValueOnce(new Promise((resolve) => (finishFirebase = resolve)));
      service.notifyShopAsk(ask);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(sentMessages().map((entry) => entry.to)).toEqual(["ExponentPushToken[b]"]);
      finishFirebase("sent");
      await service.flushPending();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("still delivers when forgetting a dead token fails", async () => {
      fcm.enabled = true;
      fcm.send.mockResolvedValueOnce("unregistered");
      repo.clearFcmTokens.mockRejectedValueOnce(new Error("db down"));
      service.notifyShopAsk(ask);
      await service.flushPending();
      const sent = fetchMock.mock.calls.flatMap((_, index) => sentMessages(index).map((entry) => entry.to));
      expect(sent.sort()).toEqual(["ExponentPushToken[a]", "ExponentPushToken[b]"]);
    });

    it("uses Expo for everyone while Firebase isn't set up", async () => {
      service.notifyShopAsk(ask);
      await service.flushPending();
      expect(fcm.send).not.toHaveBeenCalled();
      expect(sentMessages()).toHaveLength(2);
      expect(sentMessages()[0]).toMatchObject({ data: { type: "shop_ask", askId: "a1" } });
    });
  });
});

describe("Firebase helpers", () => {
  it("reads the service-account key as JSON or base64, and rejects junk", () => {
    const key = { project_id: "omt", client_email: "a@b.iam", private_key: "-----KEY-----" };
    const expected = { projectId: "omt", clientEmail: "a@b.iam", privateKey: "-----KEY-----" };
    expect(readServiceAccount(JSON.stringify(key))).toEqual(expected);
    expect(readServiceAccount(Buffer.from(JSON.stringify(key)).toString("base64"))).toEqual(expected);
    expect(readServiceAccount("")).toBeNull();
    expect(readServiceAccount(undefined)).toBeNull();
    expect(readServiceAccount("not a key")).toBeNull();
    expect(readServiceAccount(JSON.stringify({ project_id: "omt" }))).toBeNull();
  });

  it("knows a token that is gone for good from other errors", () => {
    expect(isUnregistered(404, { error: { details: [{ errorCode: "UNREGISTERED" }] } })).toBe(true);
    expect(isUnregistered(404, { error: { status: "NOT_FOUND" } })).toBe(true);
    expect(isUnregistered(403, { error: { details: [{ errorCode: "SENDER_ID_MISMATCH" }] } })).toBe(true);
    expect(
      isUnregistered(400, {
        error: { status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" },
      }),
    ).toBe(true);
    expect(isUnregistered(400, { error: { status: "INVALID_ARGUMENT", message: "Invalid data payload" } })).toBe(false);
    expect(isUnregistered(503, {})).toBe(false);
  });
});
