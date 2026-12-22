import { ReactNode } from "react"

/**
 * Pagly: the Companion App's sidebar icons (Figma 9501-1717), each drawn in
 * the middle of a 14px box as there. They take the colour and the size of
 * where they stand.
 */
const NavIcon = ({
  width,
  height,
  children,
}: {
  width: number
  height: number
  children: ReactNode
}) => (
  <svg
    viewBox={`${(width - 14) / 2} ${(height - 14) / 2} 14 14`}
    width={14}
    height={14}
    fill="none"
    aria-hidden="true"
    focusable="false"
    overflow="visible"
  >
    {children}
  </svg>
)

export const NavHome = () => (
  <NavIcon width={12.2834} height={12.8667}>
    <path
      d="M4.48338 11.55V9.76106C4.48337 9.30604 4.85432 8.93632 5.31392 8.93326H6.99747C7.45927 8.93326 7.83363 9.30388 7.83363 9.76106V9.76106V11.5555C7.83352 11.9419 8.14498 12.2576 8.53511 12.2667H9.65747C10.7763 12.2667 11.6833 11.3687 11.6833 10.2611V10.2611V5.17207C11.6774 4.73632 11.4707 4.32712 11.1222 4.06094L7.28367 0.999759C6.61121 0.466747 5.65529 0.466747 4.98283 0.999759L1.16118 4.06649C0.811318 4.3316 0.604309 4.74147 0.6 5.17763V10.2611C0.6 11.3687 1.50701 12.2667 2.62586 12.2667H3.74823C4.14804 12.2667 4.47215 11.9458 4.47215 11.55V11.55"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavAgents = () => (
  <NavIcon width={14} height={14}>
    <path
      d="M4.8125 4.375H9.1875C10.3956 4.375 11.375 5.35438 11.375 6.5625V9.1875C11.375 10.3956 10.3956 11.375 9.1875 11.375H4.8125C3.60438 11.375 2.625 10.3956 2.625 9.1875V6.5625C2.625 5.35438 3.60438 4.375 4.8125 4.375Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M7 4.375V2.45"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M7.525 2.0125C7.525 2.30245 7.28995 2.5375 7 2.5375C6.71005 2.5375 6.475 2.30245 6.475 2.0125C6.475 1.72255 6.71005 1.4875 7 1.4875C7.28995 1.4875 7.525 1.72255 7.525 2.0125Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M5.8625 7.875C5.8625 8.21327 5.58827 8.4875 5.25 8.4875C4.91173 8.4875 4.6375 8.21327 4.6375 7.875C4.6375 7.53673 4.91173 7.2625 5.25 7.2625C5.58827 7.2625 5.8625 7.53673 5.8625 7.875Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M9.3625 7.875C9.3625 8.21327 9.08828 8.4875 8.75 8.4875C8.41173 8.4875 8.1375 8.21327 8.1375 7.875C8.1375 7.53673 8.41173 7.2625 8.75 7.2625C9.08828 7.2625 9.3625 7.53673 9.3625 7.875Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M1.3125 7.4375V8.75M12.6875 7.4375V8.75"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavOrders = () => (
  <NavIcon width={11.9918} height={11.7244}>
    <path
      d="M0.600098 0.600098L1.81343 0.810098L2.37518 7.50268C2.4201 8.04926 2.87685 8.46868 3.42518 8.46693H9.78877C10.312 8.4681 10.7559 8.0831 10.83 7.5651L11.3836 3.7396C11.4454 3.31201 11.1485 2.91535 10.7215 2.85351C10.6842 2.84826 2.00826 2.84535 2.00826 2.84535"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M7.23551 5.00129H8.8531"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M3.16927 10.4891C3.34486 10.4891 3.48661 10.6314 3.48661 10.8064C3.48661 10.982 3.34486 11.1244 3.16927 11.1244C2.99369 11.1244 2.85194 10.982 2.85194 10.8064C2.85194 10.6314 2.99369 10.4891 3.16927 10.4891Z"
      fillRule="evenodd"
      clipRule="evenodd"
      fill="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M9.74945 10.4891C9.92503 10.4891 10.0674 10.6314 10.0674 10.8064C10.0674 10.982 9.92503 11.1244 9.74945 11.1244C9.57387 11.1244 9.43212 10.982 9.43212 10.8064C9.43212 10.6314 9.57387 10.4891 9.74945 10.4891Z"
      fillRule="evenodd"
      clipRule="evenodd"
      fill="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavCustomers = () => (
  <NavIcon width={13.0257} height={10.1197}>
    <path
      d="M10.0137 4.4773C10.8275 4.36297 11.454 3.6653 11.4557 2.82005C11.4557 1.98705 10.8485 1.29638 10.0522 1.16572"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M11.0875 6.43357C11.8756 6.5514 12.4257 6.82732 12.4257 7.39607C12.4257 7.78748 12.1667 8.04182 11.7478 8.20165"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M6.51313 6.67478C4.6383 6.67478 3.03705 6.95886 3.03705 8.09344C3.03705 9.22744 4.62838 9.51969 6.51313 9.51969C8.38797 9.51969 9.98863 9.23853 9.98863 8.10336C9.98863 6.96819 8.39788 6.67478 6.51313 6.67478Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M6.51313 5.0555C7.74338 5.0555 8.74088 4.05858 8.74088 2.82775C8.74088 1.5975 7.74338 0.6 6.51313 0.6C5.28288 0.6 4.28538 1.5975 4.28538 2.82775C4.28072 4.05392 5.27063 5.05142 6.4968 5.0555H6.51313Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M3.01202 4.4773C2.19769 4.36297 1.57178 3.6653 1.57003 2.82005C1.57003 1.98705 2.17728 1.29638 2.97352 1.16572"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M1.93817 6.43357C1.15008 6.5514 0.6 6.82732 0.6 7.39607C0.6 7.78748 0.859 8.04182 1.27783 8.20165"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavPromotions = () => (
  <NavIcon width={12.8667} height={10.5333}>
    <path
      d="M7.51232 0.746008V2.15768"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M7.51232 8.62672V9.80739"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M7.51232 6.62268V3.81043"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M10.3429 9.93333C11.4058 9.93333 12.2667 9.08315 12.2667 8.0335V6.52121C11.5634 6.52121 10.9969 5.96183 10.9969 5.26727C10.9969 4.5727 11.5634 4.01273 12.2667 4.01273L12.2661 2.49983C12.2661 1.45018 11.4046 0.6 10.3423 0.6H2.52437C1.4621 0.6 0.600608 1.45018 0.600608 2.49983L0.6 4.062C1.30331 4.062 1.86973 4.5727 1.86973 5.26727C1.86973 5.96183 1.30331 6.52121 0.6 6.52121V8.0335C0.6 9.08315 1.46089 9.93333 2.52376 9.93333H10.3429Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavProducts = () => (
  <NavIcon width={14} height={14}>
    <path
      d="M7.525 1.75H11.8125C11.9285 1.75 12.0398 1.79609 12.1219 1.87814C12.2039 1.96019 12.25 2.07147 12.25 2.1875V6.475C12.2467 6.7058 12.1524 6.92595 11.9875 7.0875L6.7375 12.3375C6.57394 12.4978 6.35403 12.5876 6.125 12.5876C5.89597 12.5876 5.67606 12.4978 5.5125 12.3375L1.75 8.575C1.58968 8.41144 1.49987 8.19153 1.49987 7.9625C1.49987 7.73347 1.58968 7.51356 1.75 7.35L7 2.1C7.12538 1.9221 7.31256 1.79731 7.525 1.75Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M10.5 4.375C10.5 4.85825 10.1082 5.25 9.625 5.25C9.14175 5.25 8.75 4.85825 8.75 4.375C8.75 3.89175 9.14175 3.5 9.625 3.5C10.1082 3.5 10.5 3.89175 10.5 4.375Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavInventory = () => (
  <NavIcon width={14} height={14}>
    <path
      d="M2.1875 4.375L7 2.1875L11.8125 4.375V9.625L7 11.8125L2.1875 9.625V4.375Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M2.1875 4.375L7 6.5625M7 6.5625L11.8125 4.375M7 6.5625V11.8125"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavContent = () => (
  <NavIcon width={10.2726} height={11.9131}>
    <path
      d="M6.71796 0.606883H2.83704C1.62371 0.602217 0.629126 1.56938 0.600543 2.78213V9.03138C0.573709 10.264 1.55079 11.2854 2.78338 11.3128C2.80146 11.3128 2.81896 11.3134 2.83704 11.3128H7.49729C8.71879 11.2632 9.68129 10.254 9.67254 9.03138V3.68455L6.71796 0.606883Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M6.56472 0.6V2.29692C6.56472 3.12525 7.23438 3.79667 8.06272 3.799H9.6698"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M6.45563 7.95496H3.30563"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M5.26278 5.766H3.30511"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavFinances = () => (
  <NavIcon width={14} height={14}>
    <path
      d="M2.8875 3.0625H11.1125C11.8374 3.0625 12.425 3.65013 12.425 4.375V9.625C12.425 10.3499 11.8374 10.9375 11.1125 10.9375H2.8875C2.16263 10.9375 1.575 10.3499 1.575 9.625V4.375C1.575 3.65013 2.16263 3.0625 2.8875 3.0625Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M8.575 7C8.575 7.86985 7.86985 8.575 7 8.575C6.13015 8.575 5.425 7.86985 5.425 7C5.425 6.13015 6.13015 5.425 7 5.425C7.86985 5.425 8.575 6.13015 8.575 7Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M3.7625 5.25V8.75M10.2375 5.25V8.75"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavReports = () => (
  <NavIcon width={14} height={14}>
    <path
      d="M2 11.5H12"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M3.0875 6H3.9625C4.20412 6 4.4 6.19588 4.4 6.4375V9.0625C4.4 9.30412 4.20412 9.5 3.9625 9.5H3.0875C2.84588 9.5 2.65 9.30412 2.65 9.0625V6.4375C2.65 6.19588 2.84588 6 3.0875 6Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M6.5875 2.5H7.4625C7.70412 2.5 7.9 2.69588 7.9 2.9375V9.0625C7.9 9.30412 7.70412 9.5 7.4625 9.5H6.5875C6.34588 9.5 6.15 9.30412 6.15 9.0625V2.9375C6.15 2.69588 6.34588 2.5 6.5875 2.5Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M10.0875 4.25H10.9625C11.2041 4.25 11.4 4.44588 11.4 4.6875V9.0625C11.4 9.30412 11.2041 9.5 10.9625 9.5H10.0875C9.84588 9.5 9.65 9.30412 9.65 9.0625V4.6875C9.65 4.44588 9.84588 4.25 10.0875 4.25Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavOnlineStore = () => (
  <NavIcon width={14.2857} height={10.6}>
    <path
      d="M2.9 1.03A.75.75 0 0 1 3.553.6h7.179a.75.75 0 0 1 .652.373l1.355 2.53a.6.6 0 0 1-.521.897H2.068a.6.6 0 0 1-.521-.898z"
      strokeWidth="1.2"
      stroke="currentColor"
    />
    <path
      d="M2.85733 5V9C2.85733 9.55228 3.30505 10 3.85733 10H7.57162C8.1239 10 8.57162 9.55229 8.57162 9V5"
      strokeWidth="1.2"
      stroke="currentColor"
    />
    <path
      d="M11.428 5V10"
      strokeWidth="1.2"
      strokeLinecap="round"
      stroke="currentColor"
    />
    <path
      d="M8.57156 7.85711L2.85727 7.85711"
      strokeWidth="1.2"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavSettings = () => (
  <NavIcon width={11.5758} height={12.4128}>
    <path
      d="M10.8248 3.71823L10.4617 3.08818C10.1546 2.55506 9.47385 2.37114 8.94 2.67704V2.67704C8.68588 2.82674 8.38265 2.86921 8.09718 2.79509C7.81171 2.72097 7.56745 2.53634 7.41826 2.28192C7.32228 2.12021 7.27071 1.93602 7.26875 1.74798V1.74798C7.27741 1.4465 7.16367 1.15436 6.95345 0.938096C6.74322 0.721835 6.45441 0.599876 6.15281 0.6H5.42131C5.12583 0.599997 4.84253 0.717739 4.6341 0.927174C4.42567 1.13661 4.30929 1.42047 4.31071 1.71594V1.71594C4.30195 2.326 3.80488 2.81593 3.19477 2.81587C3.00673 2.81391 2.82254 2.76234 2.66082 2.66636V2.66636C2.12697 2.36046 1.44625 2.54438 1.13908 3.0775L0.749304 3.71823C0.442508 4.25069 0.623919 4.93098 1.1551 5.23997V5.23997C1.50038 5.43931 1.71308 5.80772 1.71308 6.20641C1.71308 6.6051 1.50038 6.9735 1.1551 7.17284V7.17284C0.624594 7.47975 0.442985 8.1584 0.749304 8.68924V8.68924L1.11773 9.32464C1.26165 9.58433 1.50312 9.77596 1.78871 9.85713C2.07431 9.9383 2.38048 9.90231 2.63946 9.75713V9.75713C2.89407 9.60857 3.19746 9.56787 3.48222 9.64407C3.76697 9.72027 4.00949 9.90706 4.15586 10.1629C4.25184 10.3246 4.30342 10.5088 4.30537 10.6969V10.6969C4.30537 11.3132 4.80499 11.8128 5.42131 11.8128H6.15281C6.76705 11.8128 7.26582 11.3164 7.26875 10.7022V10.7022C7.26733 10.4058 7.38444 10.1211 7.59403 9.91155C7.80362 9.70195 8.0883 9.58484 8.3847 9.58627C8.57229 9.59129 8.75572 9.64265 8.91864 9.73577V9.73577C9.4511 10.0426 10.1314 9.86116 10.4404 9.32998V9.32998L10.8248 8.68924C10.9736 8.43383 11.0145 8.12963 10.9383 7.84401C10.8621 7.55839 10.6752 7.31491 10.419 7.16751V7.16751C10.1628 7.0201 9.97591 6.77663 9.89974 6.491C9.82358 6.20538 9.86442 5.90118 10.0132 5.64577C10.11 5.47682 10.2501 5.33674 10.419 5.23997V5.23997C10.947 4.93114 11.128 4.25483 10.8248 3.72357V3.72357V3.71823Z"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <circle
      cx="5.78973"
      cy="6.20641"
      r="1.53776"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavSearch = () => (
  <NavIcon width={10.5822} height={10.811}>
    <circle
      cx="5.09428"
      cy="5.09428"
      r="4.49428"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
    <path
      d="M8.22014 8.45355L9.98215 10.211"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

export const NavCollapse = () => (
  <NavIcon width={13.2788} height={11.9833}>
    <path
      d="M3.2794 3.19167V8.79167M10.9953 0.625H2.28353C1.367 0.625 0.625 1.39407 0.625 2.34233V9.641C0.625 10.5893 1.367 11.3583 2.28353 11.3583H10.9953C11.9118 11.3583 12.6538 10.5893 12.6538 9.641V2.34233C12.6538 1.39407 11.9109 0.625 10.9953 0.625Z"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke="currentColor"
    />
  </NavIcon>
)

/** The store button's two arrows: it opens a list to pick from. */
export const NavUpDown = () => (
  <svg
    viewBox="0 0 6.60254 12.7333"
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
    className="h-[13px] w-[7px]"
  >
    <path d="M5.90127 4.36667L0.701271 4.36667C0.536462 4.36667 0.442386 4.17851 0.541271 4.04667L3.14127 0.58C3.22127 0.473333 3.38127 0.473333 3.46127 0.58L6.06127 4.04667C6.16016 4.17851 6.06608 4.36667 5.90127 4.36667Z" />
    <path d="M0.701271 8.36667L5.90127 8.36667C6.06608 8.36667 6.16016 8.55482 6.06127 8.68667L3.46127 12.1533C3.38127 12.26 3.22127 12.26 3.14127 12.1533L0.541271 8.68667C0.442386 8.55482 0.536462 8.36667 0.701271 8.36667Z" />
  </svg>
)

/** The user row's three dots: more is behind it. */
export const NavMore = () => (
  <svg
    viewBox="0 0 15 3"
    width={15}
    height={3}
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="1.5" cy="1.5" r="1.5" />
    <circle cx="7.5" cy="1.5" r="1.5" />
    <circle cx="13.5" cy="1.5" r="1.5" />
  </svg>
)
