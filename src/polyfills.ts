/**
 * 旧浏览器（Chrome 91 / Safari 15）运行时 API 补丁。
 *
 * 构建 target 只能把新语法降级，降不了运行时 API。主包和 Monaco 的 chunk 里
 * 实际用到了下面这几个方法，而它们要到 Chrome 92/93/97 或 Safari 15.4 才有。
 * 这里只补真正用到的，避免把整套 core-js 打进产物。
 *
 * 引入顺序很重要：必须在 Vue / Sentry / Monaco 之前执行。
 * 主线程见 src/main.ts，Monaco worker 见 src/editor/workers/*.ts。
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

if (typeof (Object as any).hasOwn !== 'function') {
  Object.defineProperty(Object, 'hasOwn', {
    configurable: true,
    writable: true,
    value: (object: unknown, key: PropertyKey): boolean =>
      Object.prototype.hasOwnProperty.call(object, key),
  });
}

if (typeof (Array.prototype as any).at !== 'function') {
  Object.defineProperty(Array.prototype, 'at', {
    configurable: true,
    writable: true,
    value(this: any[], index: number): unknown {
      const length = this.length;
      const relative = Math.trunc(index) || 0;
      const position = relative < 0 ? length + relative : relative;
      return position < 0 || position >= length ? undefined : this[position];
    },
  });
}

if (typeof (String.prototype as any).at !== 'function') {
  Object.defineProperty(String.prototype, 'at', {
    configurable: true,
    writable: true,
    value(this: string, index: number): string | undefined {
      const length = this.length;
      const relative = Math.trunc(index) || 0;
      const position = relative < 0 ? length + relative : relative;
      return position < 0 || position >= length ? undefined : this.charAt(position);
    },
  });
}

if (typeof (Array.prototype as any).findLast !== 'function') {
  Object.defineProperty(Array.prototype, 'findLast', {
    configurable: true,
    writable: true,
    value(this: any[], predicate: (value: any, index: number, array: any[]) => unknown, thisArg?: unknown): unknown {
      for (let index = this.length - 1; index >= 0; index -= 1) {
        const value = this[index];
        if (predicate.call(thisArg, value, index, this)) return value;
      }
      return undefined;
    },
  });
}

if (typeof (Array.prototype as any).findLastIndex !== 'function') {
  Object.defineProperty(Array.prototype, 'findLastIndex', {
    configurable: true,
    writable: true,
    value(this: any[], predicate: (value: any, index: number, array: any[]) => unknown, thisArg?: unknown): number {
      for (let index = this.length - 1; index >= 0; index -= 1) {
        if (predicate.call(thisArg, this[index], index, this)) return index;
      }
      return -1;
    },
  });
}

if (typeof (Array.prototype as any).toReversed !== 'function') {
  Object.defineProperty(Array.prototype, 'toReversed', {
    configurable: true,
    writable: true,
    value(this: any[]): any[] {
      return Array.prototype.slice.call(this).reverse();
    },
  });
}

if (typeof (Array.prototype as any).toSorted !== 'function') {
  Object.defineProperty(Array.prototype, 'toSorted', {
    configurable: true,
    writable: true,
    value(this: any[], compareFn?: (a: any, b: any) => number): any[] {
      return Array.prototype.slice.call(this).sort(compareFn);
    },
  });
}

if (typeof (Array.prototype as any).toSpliced !== 'function') {
  Object.defineProperty(Array.prototype, 'toSpliced', {
    configurable: true,
    writable: true,
    value(this: any[], start: number, deleteCount?: number, ...items: any[]): any[] {
      const copy = Array.prototype.slice.call(this);
      if (arguments.length <= 1) copy.splice(start);
      else if (arguments.length === 2) copy.splice(start, deleteCount);
      else copy.splice(start, deleteCount as number, ...items);
      return copy;
    },
  });
}
