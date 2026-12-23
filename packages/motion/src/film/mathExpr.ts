export type MathFunction = (x: number) => number;
const functions = new Map<string, MathFunction>(
  Object.entries({
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    exp: Math.exp,
    ln: Math.log,
    log: Math.log10,
    sqrt: Math.sqrt,
    abs: Math.abs,
  }),
);

export function mathFn(source: string): MathFunction {
  const fail = (): never => {
    throw new Error("cannot read " + source.slice(0, 120));
  };
  if (source.length > 512) return fail();
  const input = source.toLowerCase().replace(/\*\*/g, "^");
  const pattern = /\d+\.?\d*|\.\d+|[a-z]+|[-+*/^()]|\S/g;
  const tokens = input.match(pattern) ?? [];
  if (tokens.length > 160 || tokens.length === 0) return fail();
  let cursor = 0;

  function sum(): MathFunction {
    let result = product();
    while (tokens[cursor] === "+" || tokens[cursor] === "-") {
      const operator = tokens[cursor++];
      const left = result,
        right = product();
      result =
        operator === "+"
          ? (x) => left(x) + right(x)
          : (x) => left(x) - right(x);
    }
    return result;
  }

  function product(): MathFunction {
    let result = signed();
    while (true) {
      const operator = tokens[cursor];
      const left = result;
      if (operator === "*" || operator === "/") {
        cursor++;
        const right = signed();
        result =
          operator === "*"
            ? (x) => left(x) * right(x)
            : (x) => left(x) / right(x);
      } else if (operator && /^[a-z(\d.]/.test(operator)) {
        const right = power();
        result = (x) => left(x) * right(x);
      } else return result;
    }
  }

  function signed(): MathFunction {
    if (tokens[cursor] !== "-") return power();
    cursor++;
    const operand = signed();
    return (x) => -operand(x);
  }

  function power(): MathFunction {
    const base = atom();
    if (tokens[cursor] !== "^") return base;
    cursor++;
    const exponent = signed();
    return (x) => Math.pow(base(x), exponent(x));
  }

  function atom(): MathFunction {
    const token = tokens[cursor++];
    if (token === "(") {
      const result = sum();
      if (tokens[cursor++] !== ")") return fail();
      return result;
    }
    if (token === "x") return (x) => x;
    if (token === "pi") return () => Math.PI;
    if (token === "e") return () => Math.E;
    const fn = functions.get(token);
    if (fn && tokens[cursor] === "(") {
      const argument = atom();
      return (x) => fn(argument(x));
    }
    if (token && /^(?:\d+\.?\d*|\.\d+)$/.test(token) && Number.isFinite(+token))
      return () => +token;
    return fail();
  }

  const evaluate = sum();
  return cursor === tokens.length ? evaluate : fail();
}
