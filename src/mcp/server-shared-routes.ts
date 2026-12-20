/**
 * The largest request read: a megabyte of text in a tool's arguments, with
 * room for what JSON adds when it escapes it.
 */
export const MAX_MESSAGE_BYTES = 3 * 1024 * 1024
