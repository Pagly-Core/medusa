import { Key, PencilSquare, Trash } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { toast, usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import {
  ActionGroup,
  ActionMenu,
} from "../../../../../components/common/action-menu"
import { useDeleteRbacRole } from "../../../../../hooks/api/rbac-roles"
import { usePermissions } from "../../../../../providers/permissions-provider"

/** Pagly: the role's "…" menu, drawn in the page header. */
export const RoleHeaderMenu = ({ role }: { role: HttpTypes.AdminRbacRole }) => {
  const { t } = useTranslation()
  const { hasPermission } = usePermissions()
  const prompt = usePrompt()
  const navigate = useNavigate()

  const { mutateAsync: deleteRole, isPending: isDeleting } = useDeleteRbacRole(
    role.id
  )

  const handleDelete = async () => {
    const confirmed = await prompt({
      title: t("roles.delete.title"),
      description: t("roles.delete.description", { name: role.name }),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })

    if (!confirmed) {
      return
    }

    try {
      await deleteRole()
      toast.success(t("roles.delete.successToast", { name: role.name }))
      navigate("/settings/roles", { replace: true })
    } catch (error) {
      toast.error((error as Error).message)
    }
  }

  const groups: ActionGroup[] = []

  if (hasPermission("rbac_role:update")) {
    groups.push({
      actions: [
        {
          icon: <PencilSquare />,
          label: t("actions.edit"),
          to: `edit`,
        },
        {
          icon: <Key />,
          label: t("roles.actions.managePermissions"),
          to: `permissions`,
        },
      ],
    })
  }

  if (hasPermission("rbac_role:delete")) {
    groups.push({
      actions: [
        {
          icon: <Trash />,
          label: t("actions.delete"),
          onClick: handleDelete,
          disabled: isDeleting,
        },
      ],
    })
  }

  // No permission to change the role: no menu (it used to draw a stray "0").
  if (!groups.length) {
    return null
  }

  return <ActionMenu groups={groups} />
}
