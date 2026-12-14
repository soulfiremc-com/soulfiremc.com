"use client"

import {
  type AdditionalField as AdditionalFieldConfig,
  type AdditionalFieldFormValue,
  DEFAULT_ADDITIONAL_FIELD_VALIDATION_DEBOUNCE_MS,
  getFormFieldErrors,
  normalizeAuthFormServerError,
  validateAdditionalFieldRequired,
  validateAdditionalFieldValue
} from "@better-auth-ui/core"
import { useAtomSet } from "@effect/atom-react"
import {
  type AnyFormApi,
  createFormHook,
  createFormHookContexts
} from "@tanstack/react-form"
import { Effect } from "effect"
import {
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  useRef
} from "react"

import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { websiteRuntime } from "@/lib/atom-runtime"
import { authErrorCause, authRequest } from "@/lib/auth/auth-action"
import { authErrorMessageKey } from "@/lib/auth/auth-error-messages"
import { useLocale } from "@/lib/i18n-react"
import { type MessageKey, resolveMessage } from "@/lib/messages"
import { AdditionalField, type AdditionalFieldProps } from "./additional-field"

const { fieldContext, formContext, useFieldContext, useFormContext } =
  createFormHookContexts()

// Form errors store catalog keys for known failures and resolve them while
// rendering, so the message follows the page language.
const DEFAULT_AUTH_FORM_SERVER_ERROR: string =
  "authUi.errors.generic" satisfies MessageKey

function useLocalizedFormErrors(errors: readonly unknown[]) {
  const locale = useLocale()
  return getFormFieldErrors(errors).map((error) => ({
    ...error,
    message: resolveMessage(locale, error.message)
  }))
}

export function focusFirstInvalidAuthFormControl(form: HTMLFormElement) {
  requestAnimationFrame(() => {
    form
      .querySelector<HTMLElement>(
        '[aria-invalid="true"]:not([disabled]), :invalid:not([disabled])'
      )
      ?.focus()
  })
}

function AuthFormFieldError({ id }: { id?: string }) {
  const field = useFieldContext<unknown>()
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid
  const errors = useLocalizedFormErrors(field.state.meta.errors)

  if (!isInvalid) return null

  return errors.length > 0 ? <FieldError id={id} errors={errors} /> : null
}

function AuthFormServerErrorMessage({ error }: { error: unknown }) {
  const formError =
    error && typeof error === "object" && "form" in error ? error.form : error
  const errors = useLocalizedFormErrors(formError ? [formError] : [])
  return errors.length > 0 ? <FieldError errors={errors} /> : null
}

function AuthFormServerError() {
  const form = useFormContext()

  return (
    <form.Subscribe selector={(state) => state.errorMap.onServer}>
      {(error) => <AuthFormServerErrorMessage error={error} />}
    </form.Subscribe>
  )
}

export function setAuthFormServerError(
  form: AnyFormApi,
  error: unknown,
  fallbackMessage: string
) {
  const normalized = normalizeAuthFormServerError(error, fallbackMessage)
  const messageKey = authErrorMessageKey(error)
  form.setErrorMap({
    onServer: {
      fields: normalized.fields ?? {},
      form: messageKey ? { message: messageKey } : normalized.form
    }
  })
}

export function clearAuthFormServerError(form: AnyFormApi) {
  form.setErrorMap({ onServer: { fields: {} } })
}

export function clearAuthFormFieldServerError(
  form: AnyFormApi,
  fieldName: string
) {
  form.setErrorMap({ onServer: undefined })
  if (!fieldName) return

  const fieldMeta = form.getFieldMeta(fieldName as never)
  if (!fieldMeta?.errorMap.onServer) return

  form.setFieldMeta(fieldName as never, (current = fieldMeta) => {
    const { onServer: _onServer, ...errorSourceMap } = current.errorSourceMap
    return {
      ...current,
      errorMap: { ...current.errorMap, onServer: undefined },
      errorSourceMap
    }
  })
}

function failAuthForm(
  form: AnyFormApi,
  error: unknown,
  serverErrorMessage: string
) {
  return Effect.sync(() => {
    if (!form.state.errorMap.onServer) {
      setAuthFormServerError(form, authErrorCause(error), serverErrorMessage)
    }
    return false
  })
}

/** Runs one auth request and shows its failure on the form. */
const runAuthFormAction = Effect.fn("runAuthFormAction")(function* ({
  form,
  action,
  serverErrorMessage = DEFAULT_AUTH_FORM_SERVER_ERROR
}: {
  form: AnyFormApi
  action: () => PromiseLike<unknown>
  serverErrorMessage?: string | undefined
}) {
  clearAuthFormServerError(form)
  return yield* authRequest(action).pipe(
    Effect.as(true),
    Effect.catch((error) => failAuthForm(form, error, serverErrorMessage))
  )
})

/** Submits the form and reports whether it passed validation. */
const submitAuthForm = Effect.fn("submitAuthForm")(function* ({
  form,
  serverErrorMessage = DEFAULT_AUTH_FORM_SERVER_ERROR
}: {
  form: AnyFormApi
  serverErrorMessage?: string | undefined
}) {
  clearAuthFormServerError(form)
  return yield* authRequest(() => form.handleSubmit()).pipe(
    Effect.map(() => form.state.isValid),
    Effect.catch((error) => failAuthForm(form, error, serverErrorMessage))
  )
})

/**
 * Sends an auth request from a button outside the submit flow, such as
 * "resend code", and shows its failure on the form. Forms share it, so runs
 * do not cancel each other.
 */
export const authFormActionAtom = websiteRuntime.fn(runAuthFormAction, {
  concurrent: true
})

/** Submits a form outside a submit event, such as after a code is complete. */
export const submitAuthFormAtom = websiteRuntime.fn(submitAuthForm, {
  concurrent: true
})

const submitAuthFormRootAtom = websiteRuntime.fn(
  Effect.fn("submitAuthFormRoot")(function* ({
    form,
    formElement,
    serverErrorMessage,
    submitting
  }: {
    form: AnyFormApi
    formElement: HTMLFormElement
    serverErrorMessage: string
    submitting: { current: boolean }
  }) {
    const isValid = yield* submitAuthForm({ form, serverErrorMessage }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          submitting.current = false
        })
      )
    )
    if (!isValid) focusFirstInvalidAuthFormControl(formElement)
  }),
  { concurrent: true }
)

type AuthFormRootProps = Omit<ComponentProps<"form">, "onSubmit"> & {
  onBeforeSubmit?: () => void
  serverErrorMessage?: string
}

function AuthFormRoot({
  children,
  onBeforeSubmit,
  onInput,
  serverErrorMessage = DEFAULT_AUTH_FORM_SERVER_ERROR,
  ...props
}: AuthFormRootProps) {
  const form = useFormContext()
  const submittingRef = useRef(false)

  const submitForm = useAtomSet(submitAuthFormRootAtom)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submittingRef.current || form.state.isSubmitting) return

    onBeforeSubmit?.()
    submittingRef.current = true
    submitForm({
      form,
      formElement: event.currentTarget,
      serverErrorMessage,
      submitting: submittingRef
    })
  }

  return (
    <form
      {...props}
      onInvalid={(event) =>
        focusFirstInvalidAuthFormControl(event.currentTarget)
      }
      onInput={(event) => {
        const target = event.target
        const fieldName =
          target instanceof HTMLInputElement ||
          target instanceof HTMLSelectElement ||
          target instanceof HTMLTextAreaElement
            ? target.name
            : ""
        clearAuthFormFieldServerError(form, fieldName)
        onInput?.(event)
      }}
      onSubmit={submit}
    >
      {children}
    </form>
  )
}

type AuthFormTextFieldProps = Omit<
  ComponentProps<typeof Input>,
  "name" | "onBlur" | "onChange" | "value"
> & {
  description?: ReactNode
  label: ReactNode
}

function AuthFormTextField({
  description,
  id,
  label,
  ...props
}: AuthFormTextFieldProps) {
  const field = useFieldContext<string>()
  const form = useFormContext()
  const isInvalid = isAuthFormFieldInvalid(field.state.meta)
  const inputId = id ?? field.name
  const errorId = `${inputId}-error`

  return (
    <Field data-invalid={isInvalid}>
      <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
      <Input
        {...props}
        aria-busy={field.state.meta.isValidating || undefined}
        aria-describedby={isInvalid ? errorId : props["aria-describedby"]}
        aria-invalid={isInvalid}
        id={inputId}
        name={field.name}
        onBlur={field.handleBlur}
        onChange={(event) => {
          clearAuthFormFieldServerError(form, field.name)
          field.handleChange(event.target.value)
        }}
        value={field.state.value}
      />
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      <AuthFormFieldError id={errorId} />
    </Field>
  )
}

function AuthFormSubmitButton({
  children,
  disabled,
  isPending,
  ...props
}: ComponentProps<typeof Button> & { isPending?: boolean }) {
  const form = useFormContext()

  return (
    <form.Subscribe
      selector={(state) => [state.isSubmitting, state.isValidating] as const}
    >
      {([isSubmitting, isValidating]) => (
        <Button
          {...props}
          aria-busy={isPending || isSubmitting || undefined}
          aria-disabled={
            disabled || isPending || isSubmitting || isValidating || undefined
          }
          disabled={disabled || isPending || isSubmitting || isValidating}
          // Keep focus on the button while the request runs, so keyboard and
          // screen reader users stay in the form when it fails.
          focusableWhenDisabled
          type="submit"
        >
          {isPending || isSubmitting ? (
            <Spinner data-icon="inline-start" />
          ) : null}
          {children}
        </Button>
      )}
    </form.Subscribe>
  )
}

type AuthFormAdditionalFieldProps = Omit<
  AdditionalFieldProps,
  "errors" | "isInvalid" | "name" | "onBlur" | "onChange" | "value"
>

function AuthFormAdditionalField(props: AuthFormAdditionalFieldProps) {
  const field = useFieldContext<AdditionalFieldFormValue>()
  const form = useFormContext()
  const isInvalid = isAuthFormFieldInvalid(field.state.meta)

  return (
    <AdditionalField
      {...props}
      errors={
        isInvalid ? getFormFieldErrors(field.state.meta.errors) : undefined
      }
      isInvalid={isInvalid}
      name={field.name}
      onBlur={field.handleBlur}
      onChange={(value) => {
        clearAuthFormFieldServerError(form, field.name)
        field.handleChange(value)
      }}
      value={field.state.value}
    />
  )
}

export const {
  useAppForm: useAuthForm,
  withFieldGroup: withAuthFieldGroup,
  withForm: withAuthForm
} = createFormHook({
  fieldComponents: {
    AuthFormAdditionalField,
    AuthFormFieldError,
    AuthFormTextField
  },
  fieldContext,
  formComponents: {
    AuthFormRoot,
    AuthFormServerError,
    AuthFormSubmitButton
  },
  formContext
})

export function isAuthFormFieldInvalid({
  isTouched,
  isValid
}: {
  isTouched: boolean
  isValid: boolean
}) {
  return isTouched && !isValid
}

export function getAuthAdditionalFieldValidators(
  field: AdditionalFieldConfig,
  requiredMessage: string
) {
  const onChange = ({ value }: { value: AdditionalFieldFormValue }) =>
    validateAdditionalFieldRequired(field, value, requiredMessage)

  if (!field.validate) return { onChange }

  return {
    onChange,
    onChangeAsync: ({ value }: { value: AdditionalFieldFormValue }) =>
      validateAdditionalFieldValue(field, value),
    onChangeAsyncDebounceMs:
      field.validateDebounceMs ??
      DEFAULT_ADDITIONAL_FIELD_VALIDATION_DEBOUNCE_MS
  }
}
