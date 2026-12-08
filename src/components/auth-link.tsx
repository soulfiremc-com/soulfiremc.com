import { Link } from "@tanstack/react-router";

function isExternalUrl(value: string) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/iu.test(value);
}

export function AuthLink({
  href,
  children,
  target,
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  if (!href) {
    return (
      <a target={target} {...props}>
        {children}
      </a>
    );
  }

  if (isExternalUrl(href)) {
    return (
      <a href={href} target={target} {...props}>
        {children}
      </a>
    );
  }

  return (
    <Link to={href} {...(target === undefined ? {} : { target })} {...props}>
      {children}
    </Link>
  );
}
