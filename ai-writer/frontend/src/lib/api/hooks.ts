import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  answerFromSources,
  createDocument,
  createFolder,
  createVersion,
  deleteDocumentForever,
  deleteFile,
  deleteFolder,
  duplicateDocument,
  getDocument,
  getMe,
  getReadiness,
  getVersion,
  listFiles,
  readFileWithAi,
  listVersions,
  restoreVersion,
  getWorkspaceOverview,
  listDocuments,
  listFolders,
  moveDocument,
  renameFolder,
  transformText,
  restoreDocument,
  saveDocument,
  searchWeb,
  trashDocument,
  updateMySettings,
  uploadFile,
} from './endpoints'
import type { CheckpointReason, DocumentListOptions, DocumentSave } from './endpoints'
import type { AiAction } from './schemas'

export const queryKeys = {
  overview: ['workspace', 'overview'] as const,
  readiness: ['health', 'ready'] as const,
  me: ['me'] as const,
}

export const useWorkspaceOverview = () =>
  useQuery({
    queryKey: queryKeys.overview,
    queryFn: ({ signal }) => getWorkspaceOverview(signal),
  })

export const useReadiness = () =>
  useQuery({
    queryKey: queryKeys.readiness,
    queryFn: ({ signal }) => getReadiness(signal),
    refetchInterval: 30_000,
  })

export const useMe = () =>
  useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => getMe(signal),
    retry: false,
  })

/** Saves preferences on the server. Failures are ignored: the choice is also kept in the browser. */
export function useSaveSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: updateMySettings,
    onSuccess: (me) => queryClient.setQueryData(queryKeys.me, me),
  })
}

export const documentKeys = {
  all: ['documents'] as const,
  list: (options: DocumentListOptions) => ['documents', 'list', options] as const,
  detail: (id: string) => ['documents', 'detail', id] as const,
}

export const useDocuments = (options: DocumentListOptions) =>
  useQuery({
    queryKey: documentKeys.list(options),
    queryFn: ({ signal }) => listDocuments(options, signal),
    // While a new search is loading, keep showing the previous results instead of flashing.
    placeholderData: keepPreviousData,
  })

export const useDocument = (id: string) =>
  useQuery({
    queryKey: documentKeys.detail(id),
    queryFn: ({ signal }) => getDocument(id, signal),
    retry: false,
    // The editor owns the working copy while it is open: never refetch underneath it.
    staleTime: Infinity,
    gcTime: 0,
  })

/** Creating, trashing, restoring and deleting change the lists, so they are refetched. */
function useListMutation<TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...documentKeys.all, 'list'] }),
  })
}

export const useCreateDocument = () =>
  useListMutation((folderId?: string) => createDocument('', folderId))
export const useMoveDocument = () =>
  useListMutation(({ id, folderId }: { id: string; folderId: string | null }) =>
    moveDocument(id, folderId),
  )
export const useDuplicateDocument = () =>
  useListMutation(({ id, title }: { id: string; title: string }) => duplicateDocument(id, title))
export const useTrashDocument = () => useListMutation(trashDocument)
export const useRestoreDocument = () => useListMutation(restoreDocument)
export const useDeleteDocumentForever = () => useListMutation(deleteDocumentForever)

/**
 * Saves are driven by the editor, which tracks the revision itself, so the open document's cache
 * is left alone. The lists are refreshed so titles and "last edited" are right when you go back.
 */
export const useSaveDocument = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...changes }: DocumentSave & { id: string }) => saveDocument(id, changes),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...documentKeys.all, 'list'] }),
  })
}

export const folderKeys = { all: ['folders'] as const }

export const useFolders = () =>
  useQuery({ queryKey: folderKeys.all, queryFn: ({ signal }) => listFolders(signal) })

export const useCreateFolder = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: createFolder,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: folderKeys.all }),
  })
}

export const useRenameFolder = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => renameFolder(id, name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: folderKeys.all }),
  })
}

/** Deleting a folder moves its documents out of it, so the document lists change too. */
export const useDeleteFolder = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteFolder,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: folderKeys.all }),
        queryClient.invalidateQueries({ queryKey: [...documentKeys.all, 'list'] }),
      ]),
  })
}

/** Asks the AI for a suggestion. Nothing is saved: the editor applies it only on Accept. */
export const useAiTransform = () =>
  useMutation({
    mutationFn: ({ action, text }: { action: AiAction; text: string }) =>
      transformText(action, text),
  })

/** Web search for the Research panel. Run only on request; nothing is cached or saved. */
export const useWebSearch = () => useMutation({ mutationFn: searchWeb })

/** Drafts an answer from the results the owner selected. Nothing is saved. */
export const useResearchAnswer = () =>
  useMutation({
    mutationFn: ({
      question,
      sources,
    }: {
      question: string
      sources: { title: string; url: string; snippet: string }[]
    }) => answerFromSources(question, sources),
  })

export const versionKeys = {
  list: (documentId: string) => ['versions', documentId, 'list'] as const,
  detail: (documentId: string, versionId: string) => ['versions', documentId, versionId] as const,
}

export const useVersions = (documentId: string, enabled: boolean) =>
  useQuery({
    queryKey: versionKeys.list(documentId),
    queryFn: ({ signal }) => listVersions(documentId, signal),
    enabled,
  })

export const useVersion = (documentId: string, versionId: string | null) =>
  useQuery({
    queryKey: versionKeys.detail(documentId, versionId ?? ''),
    queryFn: ({ signal }) => getVersion(documentId, versionId ?? '', signal),
    enabled: versionId !== null,
  })

export const useCreateVersion = (documentId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (reason: CheckpointReason) => createVersion(documentId, reason),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: versionKeys.list(documentId) }),
  })
}

export const useRestoreVersion = (documentId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ versionId, baseRevision }: { versionId: string; baseRevision: number }) =>
      restoreVersion(documentId, versionId, baseRevision),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: versionKeys.list(documentId) })
      void queryClient.invalidateQueries({ queryKey: documentKeys.all })
    },
  })
}

export const fileKeys = { all: ['files'] as const }

/** The file list refreshes by itself while any file is still being processed. */
export const useFiles = () =>
  useQuery({
    queryKey: fileKeys.all,
    queryFn: ({ signal }) => listFiles(signal),
    refetchInterval: (query) =>
      query.state.data?.some((f) => f.status === 'queued' || f.status === 'processing')
        ? 1500
        : false,
  })

export const useUploadFile = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (file: File) => uploadFile(file),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: fileKeys.all }),
  })
}

export const useReadFileWithAi = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => readFileWithAi(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: fileKeys.all }),
  })
}

export const useDeleteFile = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteFile(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: fileKeys.all }),
  })
}
