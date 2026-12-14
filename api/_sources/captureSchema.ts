import { z } from 'zod';

export const CaptureBodySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('share'),
    title: z.string().max(300).optional().default(''),
    text: z.string().max(8_000).optional().default(''),
    url: z.string().max(500).optional().default(''),
  }),
  z.object({
    kind: z.literal('photo'),
    imageBase64: z.string().min(20).max(3_500_000),
    mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  }),
  z.object({
    kind: z.literal('voice'),
    audioBase64: z.string().min(20).max(3_500_000),
    mediaType: z.enum(['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav']).default('audio/webm'),
  }),
]);
