import { registerDecorator, ValidationOptions } from 'class-validator';

export function codePointLength(value: unknown) {
  return typeof value === 'string' ? [...value].length : -1;
}

export function CodePointLength(min: number, max: number, options?: ValidationOptions) {
  return (target: object, propertyName: string) => registerDecorator({
    name: 'codePointLength', target: target.constructor, propertyName, options,
    constraints: [min, max],
    validator: {
      validate: (value: unknown) => { const n = codePointLength(value); return n >= min && n <= max; },
      defaultMessage: () => `${propertyName} must be ${min}-${max} characters`,
    },
  });
}
