import welcomeIcon from "@/assets/figma/chat-welcome.svg?no-inline";
import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { Cancel01Icon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { AI_PUBLIC_ERROR, CHAT_HISTORY_LIMIT, MAX_CHAT_TEXT_LENGTH } from "@shared/contracts/ai";
import { Conversation, ConversationContent } from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { PromptInput, PromptInputSubmit, PromptInputTextarea } from "@/components/ai-elements/prompt-input";
import { ThinkingDots } from "@/components/ai-elements/thinking";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useIsDesktop } from "@/shared/hooks/use-is-desktop";
import { apiFetch } from "@/shared/api/session-fetch";
import { useConversationTabs } from "./conversation-tabs";
import { ChatMessageParts, visibleAssistantParts } from "./widgets/message-parts";

function textParts(message: UIMessage) {
  return message.parts.filter((part): part is { type: "text"; text: string } => part.type === "text");
}

function ChatConversation({ initialMessages, conversationId, onNewConversation }: { initialMessages: UIMessage[]; conversationId: string; onNewConversation: () => void }) {
  const [input, setInput] = useState("");
  const isDesktop = useIsDesktop();
  const scrollRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const transport = new DefaultChatTransport({
    api: "/api/chat",
    fetch: apiFetch,
    prepareSendMessagesRequest: ({ body }) => ({ body: { conversationId, ...body } }),
  });
  const { messages, sendMessage, status, error, setMessages } = useChat({ id: conversationId, messages: initialMessages, throttle: 50, transport });
  const lastMessage = messages.at(-1);
  const promptTooLong = input.length > MAX_CHAT_TEXT_LENGTH;
  const limitReached = messages.length >= CHAT_HISTORY_LIMIT;
  const inFlight = status === "submitted" || status === "streaming";
  const awaitingAnswer = inFlight && (lastMessage?.role !== "assistant" || visibleAssistantParts(lastMessage, true).length === 0);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    const content = element?.firstElementChild;
    if (!element || !content) return;
    const follow = () => {
      if (followLatest.current) element.scrollTop = element.scrollHeight;
    };
    follow();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(follow);
    observer.observe(content);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (element && followLatest.current) element.scrollTop = element.scrollHeight;
  }, [messages, awaitingAnswer]);

  function updateScrollPreference() {
    const element = scrollRef.current;
    if (element) followLatest.current = element.scrollHeight - element.clientHeight - element.scrollTop <= 4;
  }

  function submit(prompt = input) {
    const text = prompt.trim();
    if (!text || text.length > MAX_CHAT_TEXT_LENGTH || inFlight || limitReached) return;
    if (prompt === input) setInput("");
    followLatest.current = true;
    void sendMessage({ text }, { body: { text, idempotencyKey: crypto.randomUUID() } });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (!isDesktop) return;
    event.preventDefault();
    if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) {
      const textarea = event.currentTarget;
      const { selectionStart, selectionEnd, value } = textarea;
      const nextValue = `${value.slice(0, selectionStart)}\n${value.slice(selectionEnd)}`;
      if (nextValue.length > MAX_CHAT_TEXT_LENGTH) return;
      textarea.value = nextValue;
      textarea.setSelectionRange(selectionStart + 1, selectionStart + 1);
      setInput(nextValue);
      return;
    }
    submit();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Conversation className="-mx-5 [overflow-anchor:none] lg:-mx-9" onScroll={updateScrollPreference} ref={scrollRef}>
        <ConversationContent className="gap-3 px-5 py-0 lg:px-9">
          {messages.length === 0 ? (
            <>
              <section className="grid gap-1.5 rounded-2xl border border-border bg-surface p-[15px]">
                <span className="grid size-[42px] place-items-center rounded-[14px] bg-surface-muted"><img alt="" className="monai-icon" src={welcomeIcon} /></span>
                <h2 className="text-[17px] font-bold">درباره خرج‌هایت بپرس</h2>
                <p className="text-xs leading-5 text-muted-foreground">از تراکنش‌ها و دسته‌های هزینه‌ات سؤال کن.</p>
              </section>
              <div className="grid gap-3">{["این ماه چقدر خرج کردم؟", "بیشترین هزینه‌ام در کدام دسته بود؟", "درآمد و هزینه این ماه را مقایسه کن"].map((prompt) => <Button className="h-[46px] rounded-[14px] border border-border" key={prompt} onClick={() => setInput(prompt)} variant="secondary">{prompt}</Button>)}</div>
            </>
          ) : (
            messages.map((message, index) => {
              const assistant = message.role === "assistant";
              const parts = assistant ? visibleAssistantParts(message, inFlight && message === lastMessage) : [];
              if (assistant && parts.length === 0) return null;
              const hasWidget = parts.some((part) => part.kind === "widget");
              const widgetOnly = hasWidget && parts.every((part) => part.kind === "widget");
              const previous = messages[index - 1];
              const prompt = previous?.role === "user" ? textParts(previous).map((part) => part.text).join("") : "";
              return (
                <Message from={message.role} key={message.id}>
                  <MessageContent className={cn("flex min-w-0 flex-col gap-3",
                    hasWidget && "max-w-[42rem] border-0 bg-transparent p-0 [&_.markdown-body]:text-[13px] [&_.markdown-body]:leading-6")} from={message.role}>
                    {assistant ? <>
                      {!widgetOnly && <span className="text-xs font-semibold text-primary">مانای</span>}
                      <ChatMessageParts onRefresh={prompt && !inFlight && !limitReached ? () => submit(prompt) : undefined} parts={parts} />
                    </> : textParts(message).map((part, index) => <MessageResponse key={index}>{part.text}</MessageResponse>)}
                  </MessageContent>
                </Message>
              );
            })
          )}
          {awaitingAnswer && (
            <Message className="pe-1 py-1.5" from="assistant">
              <div aria-label="در حال دریافت پاسخ" className="flex items-center gap-2" role="status"><ThinkingDots /><span className="sr-only">در حال دریافت پاسخ</span></div>
            </Message>
          )}
        </ConversationContent>
      </Conversation>
      {error && <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 rounded-lg bg-expense/10 p-3 text-sm text-expense" role="alert"><span>{AI_PUBLIC_ERROR} دوباره تلاش کن.</span><Button onClick={() => { const lastUser = [...messages].reverse().find((message) => message.role === "user"); const text = lastUser ? textParts(lastUser).map((part) => part.text).join("") : input; if (lastUser) setMessages(messages.filter((message) => message.id !== lastUser.id)); submit(text); }} variant="outline">تلاش دوباره</Button></div>}
      {limitReached && <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-muted p-3 text-sm text-muted-foreground" role="status"><span>این گفت‌وگو به سقف {new Intl.NumberFormat("fa-IR").format(CHAT_HISTORY_LIMIT)} پیام رسیده است. برای ادامه، گفت‌وگوی جدید باز کن.</span><Button onClick={onNewConversation} size="sm" variant="outline">گفت‌وگوی جدید</Button></div>}
      <PromptInput className="mx-auto mt-1 w-full max-w-3xl" data-chat-composer="" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <PromptInputTextarea
          disabled={limitReached}
          maxLength={MAX_CHAT_TEXT_LENGTH}
          onChange={(event) => setInput(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
          aria-label="پیام گفت‌وگو"
          placeholder="پیامت را بنویس…"
          value={input}
        />
        <PromptInputSubmit disabled={!input.trim() || promptTooLong || status === "submitted" || status === "streaming" || limitReached}>
          {status === "submitted" || status === "streaming" ? "در حال پاسخ" : "ارسال"}
        </PromptInputSubmit>
      </PromptInput>
      <p className="mx-auto mt-2 hidden w-full max-w-3xl text-xs text-muted-foreground lg:block">
        ارسال با Enter — خط جدید با Shift+Enter یا Ctrl+Enter
      </p>
    </div>
  );
}

function conversationTitle(number: number) {
  return `گفت‌وگوی ${new Intl.NumberFormat("fa-IR").format(number)}`;
}

export function ChatView() {
  const { conversationsResult, conversations, activeId, history, closeConversation, newConversation, selectConversation, creating } = useConversationTabs();

  if (conversationsResult.isPending) {
    return (
      <div className="grid min-h-[calc(100dvh-12rem)] place-content-center lg:min-h-[calc(100dvh-10rem)]">
        <WaitingIndicator label="در حال بارگذاری گفت‌وگو" />
      </div>
    );
  }
  if (conversationsResult.isError) {
    return (
      <div className="grid min-h-[calc(100dvh-12rem)] place-content-center justify-items-center gap-3 lg:min-h-[calc(100dvh-10rem)]">
        <p className="text-sm text-muted-foreground">گفت‌وگو بارگذاری نشد.</p>
        <Button onClick={() => void conversationsResult.refetch()} variant="secondary">تلاش دوباره</Button>
      </div>
    );
  }

  return <div className="flex h-[calc(100dvh-120px-var(--mobile-nav-height))] min-h-72 flex-col gap-3 lg:h-[calc(100dvh-152px)]"><div aria-label="فهرست گفت‌وگوها" className="flex shrink-0 items-center gap-2 overflow-x-auto">{conversations.map((conversation) => { const active = conversation.id === activeId; const title = conversationTitle(conversation.number); return <div className={`flex min-h-11 shrink-0 items-center rounded-xl ${active ? "bg-primary text-primary-foreground" : "hover:bg-accent hover:text-accent-foreground"}`} key={conversation.id}><Button aria-current={active ? "page" : undefined} className="min-h-11 min-w-[76px] font-semibold hover:bg-transparent hover:text-inherit dark:hover:bg-transparent" onClick={() => selectConversation(conversation.id)} size="sm" variant="ghost">{title}</Button><Button aria-label={`بستن ${title}`} className="size-11 hover:bg-transparent hover:text-inherit dark:hover:bg-transparent" onClick={() => closeConversation(conversation.id)} size="icon-sm" variant="ghost"><HugeiconsIcon icon={Cancel01Icon} size={14} /></Button></div>; })}<Button className="ms-auto h-[46px] min-w-[150px] shrink-0 rounded-[14px] border border-border px-4" disabled={creating} onClick={newConversation} size="sm" variant="secondary"><HugeiconsIcon icon={PlusSignIcon} size={16} />گفت‌وگوی جدید</Button></div>{activeId == null || history.isPending ? <ChatLoading /> : history.isError ? <div className="grid min-h-0 flex-1 place-content-center justify-items-center gap-3"><p className="text-sm text-muted-foreground">پیام‌ها بارگذاری نشد.</p><Button onClick={() => void history.refetch()} variant="secondary">تلاش دوباره</Button></div> : <ChatConversation conversationId={activeId} initialMessages={history.data?.messages ?? []} key={activeId} onNewConversation={newConversation} />}</div>;
}

function ChatLoading() {
  return <div className="grid min-h-0 flex-1 place-content-center"><WaitingIndicator label="در حال بارگذاری پیام‌ها" /></div>;
}
