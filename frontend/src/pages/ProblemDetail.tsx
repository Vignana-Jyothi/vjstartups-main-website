import { hasUpvoted } from "@/utils/upvotes";
import { useParams, Link, useNavigate } from "react-router-dom";
import { PageHero } from "@/components/design-system/PageHero";
import UpvoteButton from "@/components/UpvoteButton";
import axios from "axios";
import { useEffect, useState, type CSSProperties } from "react";
import "@/components/design-system/listing.css";
import "@/components/design-system/detail.css";
import { useUser } from "../pages/UserContext";
import CommentSection from "@/components/CommentSection";
import { 
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { API_BASE } from "@/config/api";

interface ReplyItem {
  id: string;
  author: string;
  avatar: string;
  content: string;
  timestamp: string;
  likes: number;
  isLiked: boolean;
  replies: ReplyItem[];
}

interface CommentItem {
  id: string;
  author: string;
  avatar: string;
  content: string;
  timestamp: string;
  likes: number;
  isLiked: boolean;
  replies: ReplyItem[];
}

interface ApiReply {
  replyId?: string;
  id?: string;
  name?: string;
  reply?: string;
  text?: string;
  createdAt?: string;
  likedBy?: Array<string | { userEmail?: string | null }>;
}

interface ApiComment {
  commentId?: string;
  id?: string;
  name?: string;
  text?: string;
  comment?: string;
  createdAt?: string;
  likedBy?: Array<string | { userEmail?: string | null }>;
  replies?: ApiReply[];
}

const ProblemDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useUser();

  interface ProblemSummary {
    problemId: string;
    title: string;
    briefparagraph?: string;
    description?: string;
    background?: string;
    scalability?: string;
    marketSize?: string;
    existingSolutions?: string;
    currentGaps?: string;
    targetCustomers?: string;
    collaborators?: string[];
    tags?: string[];
    image?: string;
    upvotes?: number;
    upvotedBy?: Array<string | { userEmail?: string | null }>;
    addedByEmail?: string;
    addedByName?: string;
    createdAt?: string;
  }

  const [problem, setProblem] = useState<ProblemSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<"auth" | "missing" | "error" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);

  // Format date to readable format
  const formatDate = (dateString: string) => {
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return dateString || "—";
      return date.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch (error) {
      return dateString || "—";
    }
  };

  const formatCommentTimestamp = (dateString?: string) => {
    if (!dateString) return "";
    const d = new Date(dateString);
    return isNaN(d.getTime()) ? "" : d.toLocaleString();
  };

  const mapCommentsFromBackend = (backendComments: ApiComment[]): CommentItem[] => {
    return (backendComments || []).map((c) => ({
      id: c.commentId || c.id || "",
      author: c.name || "Anonymous",
      avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(c.name || "A")}`,
      content: c.text || c.comment || "",
      timestamp: formatCommentTimestamp(c.createdAt),
      likes: Array.isArray(c.likedBy) ? c.likedBy.length : 0,
      isLiked: hasUpvoted(c.likedBy, user?.email),
      replies: Array.isArray(c.replies)
        ? c.replies.map((r) => ({
            id: r.replyId || r.id || "",
            author: r.name || "Anonymous",
            avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(r.name || "A")}`,
            content: r.reply || r.text || "",
            timestamp: formatCommentTimestamp(r.createdAt),
            likes: Array.isArray(r.likedBy) ? r.likedBy.length : 0,
            isLiked: hasUpvoted(r.likedBy, user?.email),
            replies: [],
          }))
        : [],
    }));
  };

  const handleDeleteProblem = async () => {
    if (!problem?.problemId || !user?.email) return;

    try {
      setDeleting(true);
      await axios.delete(
        `${API_BASE}/problem-api/problems/${problem.problemId}`,
        user.sessionToken ? { headers: { Authorization: `Bearer ${user.sessionToken}` } } : undefined
      );
      
      toast({
        title: "Problem Deleted",
        description: "The problem has been successfully deleted.",
      });
      
      navigate('/problems');
    } catch (err: unknown) {
      console.error("Error deleting problem:", err);
      const axiosErr = axios.isAxiosError(err) ? err : null;
      const msg = (axiosErr?.response?.data as { message?: string } | undefined)?.message;
      toast({
        title: "Error",
        description: msg || "Failed to delete problem",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  // Scroll to top when component mounts
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  
  // Fetch problem data
  useEffect(() => {
    const fetchProblem = async () => {
      setLoadError(null);
      try {
        const res = await axios.get(
          `${API_BASE}/problem-api/problems/${id}`
        );
        setProblem(res.data);

        const commentsRes = await axios.get(
          `${API_BASE}/problem-api/problem/${res.data.problemId}/comments`
        );

        setComments(mapCommentsFromBackend(commentsRes.data.comments || []));
      } catch (err: unknown) {
        console.error(err);
        const status = axios.isAxiosError(err) ? err.response?.status : undefined;
        if (status === 401) setLoadError("auth");
        else if (status === 404) setLoadError("missing");
        else setLoadError("error");
      } finally {
        setLoading(false);
      }
    };
    
    fetchProblem();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.email]);

  const handleAddComment = async (content: string) => {
    if (!problem?.problemId) return false;
    if (!user?.email) {
      toast({
        title: "Login required",
        description: "Please sign in to post a comment.",
        variant: "destructive",
      });
      return false;
    }

    try {
      const res = await axios.post(
        `${API_BASE}/problem-api/problem/${problem.problemId}/comment`,
        {
          comment: content,
          name: user.name || user.email,
          email: user.email,
        }
      );
      setComments(mapCommentsFromBackend(res.data.comments || []));
      return true;
    } catch (err: unknown) {
      console.error("Error adding comment:", err);
      const msg = axios.isAxiosError(err) ? (err.response?.data as { message?: string } | undefined)?.message : undefined;
      toast({
        title: "Failed to post comment",
        description: msg || "Please try again.",
        variant: "destructive",
      });
      return false;
    }
  };

  const handleLikeComment = async (commentId: string, replyId?: string) => {
    if (!problem?.problemId) return;
    if (!user?.email) {
      toast({
        title: "Login required",
        description: "Please sign in to like comments.",
        variant: "destructive",
      });
      return;
    }

    try {
      const res = await axios.post(
        `${API_BASE}/problem-api/problem/${problem.problemId}/comment/${commentId}/like`,
        { email: user.email, replyId: replyId || null }
      );
      setComments(mapCommentsFromBackend(res.data.comments || []));
    } catch (err: unknown) {
      console.error("Error liking comment/reply:", err);
      const msg = axios.isAxiosError(err) ? (err.response?.data as { message?: string } | undefined)?.message : undefined;
      toast({
        title: "Action failed",
        description: msg || "Could not update like.",
        variant: "destructive",
      });
    }
  };

  const handleReply = async (commentId: string, content: string) => {
    if (!problem?.problemId) return false;
    if (!user?.email) {
      toast({
        title: "Login required",
        description: "Please sign in to reply.",
        variant: "destructive",
      });
      return false;
    }

    try {
      const res = await axios.post(
        `${API_BASE}/problem-api/problem/${problem.problemId}/comment/${commentId}/reply`,
        {
          reply: content,
          name: user.name || user.email,
          email: user.email,
        }
      );

      setComments(mapCommentsFromBackend(res.data.comments || []));
      return true;
    } catch (err: unknown) {
      console.error("Error adding reply:", err);
      const msg = axios.isAxiosError(err) ? (err.response?.data as { message?: string } | undefined)?.message : undefined;
      toast({
        title: "Failed to post reply",
        description: msg || "Please try again.",
        variant: "destructive",
      });
      return false;
    }
  };

  if (loading) {
    return (
      <div className="page-shell lx dt" style={{ "--lx-accent": "var(--pink)" } as CSSProperties}>
        <div className="lx-section"><div className="lx-loading">Loading problem</div></div>
      </div>
    );
  }

  if (!problem) {
    return (
      <div className="page-shell lx dt" style={{ "--lx-accent": "var(--pink)" } as CSSProperties}>
        <div className="lx-section">
          <div className="lx-empty">
            <strong>
              {loadError === "auth"
                ? "Sign in to view this problem."
                : loadError === "error"
                ? "Couldn't load problem."
                : "Problem not found"}
            </strong>
            {loadError === "auth" ? (
              <Link to="/login" className="lx-cta">Sign in ↗</Link>
            ) : (
              <Link to="/problems" className="lx-cta">All problems ↗</Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  const userEmailLower = user?.email?.toLowerCase();
  const canEditDelete = Boolean(
    userEmailLower && (
      userEmailLower === problem.addedByEmail?.toLowerCase() ||
      problem.collaborators?.some((c: string) => c?.toLowerCase() === userEmailLower)
    )
  );

  const upvote = async () => {
    // Upvoting needs an account (it is recorded against the user); send visitors to sign in.
    if (!user?.email) {
      navigate("/login");
      return;
    }
    try {
      const res = await axios.post(
        `${API_BASE}/problem-api/problem/${problem.problemId}/upvote`,
        { email: user?.email }
      );
      setProblem(res.data);
    } catch (err) {
      console.error("Error upvoting problem:", err);
    }
  };

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: problem.title, url });
      else {
        await navigator.clipboard.writeText(url);
        toast({ title: "Link copied", description: "Share it with someone who feels this problem." });
      }
    } catch {
      /* share sheet dismissed */
    }
  };

  const fields: [string, string | undefined][] = [
    ["Target customers", problem.targetCustomers],
    ["Background", problem.background],
    ["Current gaps", problem.currentGaps],
    ["Existing solutions", problem.existingSolutions],
    ["Scalability", problem.scalability],
    ["Market size & stats", problem.marketSize],
  ];
  const filled = fields.filter(([, value]) => value && String(value).trim());
  const lead = problem.description && problem.description !== problem.briefparagraph ? problem.description : "";

  return (
    <div className="page-shell lx dt" style={{ "--lx-accent": "var(--pink)" } as CSSProperties}>
      <PageHero
        kind="document"
        eyebrow="Problem"
        title={problem.title}
        description={problem.briefparagraph || problem.description || ""}
        backLink={{ label: "Problems", to: `/problems#problem-${problem.problemId}` }}
        accent="pink"
        stats={[
          { value: String(problem.upvotes || 0), label: "Upvotes" },
          { value: String(comments.length), label: "Comments" },
          { value: formatDate(problem.createdAt), label: "Published" },
        ]}
      />

      <section className="lx-section dt-grid">
        <div className="dt-main">
          {problem.image && (
            <figure className="dt-figure">
              <img src={problem.image} alt="" />
            </figure>
          )}
          {lead && <p className="lx-lead dt-lead">{lead}</p>}
          {filled.length > 0 && (
            <div className="dt-fields">
              {filled.map(([label, value], i) => (
                <section key={label} className="dt-field">
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <h3>{label}</h3>
                    <p>{value}</p>
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>

        <aside className="dt-side">
          <div className="dt-card">
            <div className="dt-vote">
              <UpvoteButton upvotes={problem.upvotes || 0} hasUpvoted={hasUpvoted(problem.upvotedBy, user?.email)} onClick={upvote} />
              <span>{problem.upvotes === 1 ? "person feels this" : "people feel this"}</span>
            </div>
            <dl className="dt-facts">
              <div><dt>Posted by</dt><dd>{problem.addedByName || "Anonymous"}</dd></div>
              <div><dt>Published</dt><dd>{formatDate(problem.createdAt)}</dd></div>
              <div><dt>Discussion</dt><dd>{comments.length} {comments.length === 1 ? "comment" : "comments"}</dd></div>
            </dl>
            {problem.tags?.length > 0 && (
              <div className="lx-tags">
                {problem.tags.map((tag: string) => <span key={tag} className="lx-tag is-static">{tag}</span>)}
              </div>
            )}
            <div className="dt-actions">
              <Link to={`/ideas?problem=${problem.problemId}`} className="lx-cta">Ideas answering this ↗</Link>
              <button type="button" className="lx-textbtn" onClick={share}>Share ↗</button>
              {canEditDelete && (
                <>
                  <Link to={`/update-problem/${problem.problemId}`} state={{ problem }} data-no-transition className="lx-textbtn">Edit ↗</Link>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button type="button" className="lx-textbtn dt-danger">Delete</button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this problem?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This permanently deletes "{problem.title}" and its discussion. It cannot be undone.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDeleteProblem} disabled={deleting} className="bg-red-600 hover:bg-red-700 text-white">
                          {deleting ? "Deleting..." : "Delete problem"}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              )}
            </div>
          </div>
        </aside>
      </section>

      <section className="lx-section dt-discussion">
        <div className="lx-sec-head">
          <span>Discussion / {comments.length}</span>
          <h2>What people think</h2>
        </div>
        <CommentSection comments={comments} onAddComment={handleAddComment} onLikeComment={handleLikeComment} onReply={handleReply} />
      </section>
    </div>
  );
};

export default ProblemDetail;
