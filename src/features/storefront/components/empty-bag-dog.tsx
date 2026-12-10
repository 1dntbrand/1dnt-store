/*
 * The dog's face is Lucide's "dog" icon (lucide.dev), ISC License:
 * Copyright (c) 2026 Lucide Icons and Contributors.
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 * Changed here: the outline of the head is split into left ear, crown and
 * right ear, so the right ear can lift on its own.
 */

/**
 * The empty bag's companion. Each time the empty bag opens, the dog peeks
 * in, tilts its head and lifts an ear, once (motion.css).
 */
export function EmptyBagDog() {
  return (
    <svg
      className="cart-empty-dog"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M11.25 16.25h1.5L12 17z" />
      <path d="M8 14v.5" />
      <path d="M16 14v.5" />
      <path d="M4.42 11.247A13.2 13.2 0 0 0 4 14.556C4 18.728 7.582 21 12 21s8-2.272 8-6.444a11.7 11.7 0 0 0-.493-3.309" />
      <path d="M8.5 8.5c-.384 1.05-1.083 2.028-2.344 2.5-1.931.722-3.576-.297-3.656-1-.113-.994 1.177-6.53 4-7 1.923-.321 3.651.845 3.651 2.235" />
      <path d="M10.151 5.235A7.5 7.5 0 0 1 14 5.277" />
      <path
        className="cart-empty-dog-ear"
        d="M14 5.277c0-1.39 1.844-2.598 3.767-2.277 2.823.47 4.113 6.006 4 7-.08.703-1.725 1.722-3.656 1-1.261-.472-1.855-1.45-2.239-2.5"
      />
    </svg>
  );
}
