import { LoaderFunctionArgs, Outlet } from "react-router-dom"

type PlatformPage = "workflows" | "searchIndexes"

export const PlatformRoute = (_: { page: PlatformPage }) => <Outlet />

export const whenPlatformPage =
  <T,>(_page: PlatformPage, loader: (args: LoaderFunctionArgs) => T) =>
  (args: LoaderFunctionArgs) =>
    loader(args)
