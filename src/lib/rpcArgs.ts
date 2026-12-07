/**
 * Os tipos gerados do Supabase descrevem argumentos opcionais de funções (RPC)
 * como `string | undefined`, sem `null`. Mas `undefined` OMITE o argumento
 * (o Postgres usa o valor padrão), enquanto `null` envia NULL explícito.
 * Use este helper quando a intenção é mandar NULL.
 */
export function sqlNull<T>(v: T | null | undefined): T | undefined {
  return (v ?? null) as unknown as T | undefined;
}
