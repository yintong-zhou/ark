export function isOpenRouterChatModel(value: unknown): value is string {
  return isOpenRouterModel(value) && !/^mistralai\/voxtral-.*realtime/i.test(value) && !/:(batch|online)(:|$)/i.test(value);
}

/** Some catalog entries omit supported_parameters. In that case tool support is unknown. */
export type OpenRouterModelInfo = { id: string; name: string; supportsTools?: boolean };

/** Validate syntax only. Private models and aliases may be absent from the public catalog. */
export function isOpenRouterModel(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 &&
    /^~?[a-zA-Z0-9][\w.-]*\/[a-zA-Z0-9][\w.-]*(?::[\w.-]+)*$/.test(value);
}
