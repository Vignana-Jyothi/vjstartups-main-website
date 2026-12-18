import { hasUpvoted } from "@/utils/upvotes";
import { useState, useEffect, type CSSProperties } from "react";
import "@/components/design-system/listing.css";
import "@/components/design-system/detail.css";
import { CardCover } from "@/components/design-system/CardCover";
import { useParams, Link } from "react-router-dom";
import { extractIdeaIdFromSlug, generateIdeaSlug } from "@/utils/slugUtils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import UpvoteButton from "@/components/UpvoteButton";
import CommentSection from "@/components/CommentSection";
import StageTransitionModal from "@/components/StageTransitionModal";
import StartupPromoCard from "@/components/StartupPromoCard";
import { PageHero } from "@/components/design-system/PageHero";
import { stageLabels } from "@/data/mockData";
import axios from "axios";
import { useUser } from "./UserContext";
import { API_BASE } from "@/config/api";
import { toast } from "@/hooks/use-toast";

interface IdeaLinkItem {
  title: string;
  description?: string;
  url: string;
  accessLevel?: string;
}

interface IdeaAttachmentItem {
  name?: string;
  url?: string;
  accessLevel?: string;
}

interface IdeaTeamMember {
  name: string;
  role?: string;
  email?: string;
}

interface IdeaReplyItem {
  replyId?: string;
  id?: string;
  author?: string;
  content?: string;
  createdAt?: string;
  likes?: Array<string | { userEmail?: string | null }>;
}

interface IdeaCommentItem {
  commentId?: string;
  id?: string;
  author?: string;
  content?: string;
  createdAt?: string;
  likes?: Array<string | { userEmail?: string | null }>;
  replies?: IdeaReplyItem[];
}

interface IdeaDetailData {
  ideaId: string;
  title: string;
  description: string;
  titleImage?: string;
  stage: number;
  mentor?: string;
  contact?: string;
  targetCustomers?: string;
  addedByEmail?: string;
  upvotes?: number;
  upvotedBy?: Array<string | { userEmail?: string | null }>;
  team?: IdeaTeamMember[];
  collaborators?: string[];
  links?: IdeaLinkItem[];
  attachments?: IdeaAttachmentItem[];
  relatedProblemId?: string;
  startupStatus?: {
    isWorthy?: boolean;
    hasStartupCreated?: boolean;
    level?: string;
  };
}

interface RelatedProblemData {
  problemId: string;
  title: string;
}

const safeExternalUrl = (raw?: string) => (raw && /^https?:\/\//i.test(raw.trim()) ? raw.trim() : null);

export default function IdeaDetail() {
  const { slug } = useParams();
  const id = extractIdeaIdFromSlug(slug || '');
  const [idea, setIdea] = useState<IdeaDetailData | null>(null);
  const [problem, setProblem] = useState<RelatedProblemData | null>(null);
  const [comments, setComments] = useState<IdeaCommentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<"auth" | "missing" | "error" | null>(null);
  const [showAllAttachments, setShowAllAttachments] = useState(false);
  const [showAllLinks, setShowAllLinks] = useState(false);
  const [showStageTransition, setShowStageTransition] = useState(false);
  const [showAddAttachment, setShowAddAttachment] = useState(false);
  const [showAddLink, setShowAddLink] = useState(false);
  const [editingLink, setEditingLink] = useState(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [newLink, setNewLink] = useState({ title: '', description: '', url: '', accessLevel: 'public' });
  const { user } = useUser();
  
  // Handle upvoting an idea
  const handleUpvote = async (ideaId: string) => {
    if (!user?.email) return;

    try {
      const res = await axios.post(
        `${API_BASE}/idea-api/idea/${ideaId}/upvote`,
        { email: user.email }
      );

      // Update the idea in state
      setIdea(prev => prev ? {
        ...prev,
        upvotes: res.data.upvotes,
        upvotedBy: res.data.upvotedBy
      } : prev);
    } catch (err) {
      console.error("Error toggling upvote:", err);
    }
  };

  // Handle stage transition completion
  const handleStageTransitionComplete = async () => {
    // Reload the entire idea data to get updated startup status
    if (id && user?.email) {
      try {
        const ideaResponse = await axios.get(`${API_BASE}/idea-api/ideas/${id}`, {
          params: { userEmail: user?.email },
          headers: { 'user-email': user?.email }
        });
        setIdea(ideaResponse.data);
        
        console.log('✅ Idea reloaded after stage transition');
        console.log('New startup status:', ideaResponse.data.startupStatus);
      } catch (error) {
        console.error('❌ Error reloading idea after stage transition:', error);
        // Fallback to just updating stage if reload fails
        if (idea) {
          setIdea(prev => prev ? {
            ...prev,
            stage: prev.stage + 1
          } : prev);
        }
      }
    }
    setShowStageTransition(false);
  };

  // Debug function to reset stage for testing
  const handleResetStage = async (newStage: number) => {
    if (!idea || !user?.email) return;
    
    try {
      const formData = new FormData();
      formData.append('stage', newStage.toString());
      formData.append('email', user.email);
      
      await axios.put(`${API_BASE}/idea-api/idea/${idea.ideaId}`, formData, {
        headers: { Authorization: `Bearer ${user.sessionToken}` }
      });
      
      setIdea(prev => prev ? {
        ...prev,
        stage: newStage
      } : prev);
      
      console.log(`Stage reset to ${newStage} successfully`);
    } catch (error) {
      console.error('Error resetting stage:', error);
    }
  };
  
  // Fetch idea details
  useEffect(() => {
    const fetchIdeaDetails = async () => {
      if (!id) {
        setLoadError("missing");
        setLoading(false);
        return;
      }
      
      try {
        const ideaResponse = await axios.get(`${API_BASE}/idea-api/ideas/${id}`, {
          params: { userEmail: user?.email },
          headers: user?.email ? { 'user-email': user.email } : undefined
        });
        setIdea(ideaResponse.data);
        
        // Fetch related problem if available (non-fatal if the problem was removed)
        if (ideaResponse.data.relatedProblemId) {
          try {
            const problemResponse = await axios.get(
              `${API_BASE}/problem-api/problems/${ideaResponse.data.relatedProblemId}`
            );
            setProblem(problemResponse.data);
          } catch (problemError) {
            console.warn("Could not load related problem:", problemError);
            setProblem(null);
          }
        }
        
        // Fetch comments
        const commentsResponse = await axios.get(
          `${API_BASE}/idea-api/ideas/${id}/comments`
        );
        
        // Make sure we have a proper array of comment objects
        const safeComments: IdeaCommentItem[] = Array.isArray(commentsResponse.data)
          ? commentsResponse.data.filter((comment): comment is IdeaCommentItem => Boolean(comment && typeof comment === 'object')).map(comment => ({ ...comment }))
          : [];
          
        setComments(safeComments);
      } catch (error: unknown) {
        console.error("Error fetching idea details:", error);
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        if (status === 401) setLoadError("auth");
        else if (status === 404) setLoadError("missing");
        else setLoadError("error");
      } finally {
        setLoading(false);
      }
    };
    
    fetchIdeaDetails();
  }, [id, user?.email]);

  if (loading) {
    return (
      <div className="page-shell lx dt" style={{ "--lx-accent": "var(--lime)" } as CSSProperties}>
        <div className="lx-section"><div className="lx-loading">Loading idea</div></div>
      </div>
    );
  }

  if (!idea) {
    return (
      <div className="page-shell lx dt" style={{ "--lx-accent": "var(--lime)" } as CSSProperties}>
        <div className="lx-section">
          <div className="lx-empty">
            <strong>
              {loadError === "auth"
                ? "Sign in to view this idea."
                : loadError === "error"
                ? "Couldn't load idea."
                : "Idea not found"}
            </strong>
            {loadError === "auth" ? (
              <Link to="/login" className="lx-cta">Sign in ↗</Link>
            ) : (
              <Link to="/ideas" className="lx-cta">All ideas ↗</Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  const handleAddComment = async (content: string) => {
    if (!id) return false;
    if (!user?.email) {
      toast({
        title: "Login required",
        description: "Please sign in to post a comment.",
        variant: "destructive",
      });
      return false;
    }
    
    try {
      const response = await axios.post(
        `${API_BASE}/idea-api/ideas/${id}/comments`,
        {
          author: user.name || user.email,
          content,
          email: user.email
        }
      );
      
      // Add the new comment to the list
      setComments((prev) => [...prev, response.data]);
      return true;
    } catch (error: unknown) {
      console.error("Error adding comment:", error);
      const msg = axios.isAxiosError(error) ? (error.response?.data as { message?: string } | undefined)?.message : undefined;
      toast({
        title: "Failed to add comment",
        description: msg || "Please try again.",
        variant: "destructive",
      });
      return false;
    }
  };

  const handleLikeComment = async (commentId: string, replyId?: string) => {
    if (!id) return;
    if (!user?.email) {
      toast({
        title: "Login required",
        description: "Please sign in to like comments.",
        variant: "destructive",
      });
      return;
    }
    
    try {
      const response = await axios.post(
        `${API_BASE}/idea-api/ideas/${id}/comments/${commentId}/like`,
        { email: user.email, ...(replyId ? { replyId } : {}) }
      );
      
      // Update the comment in the list - make sure we don't accidentally use the whole comment object directly
      setComments((prev) => prev.map(comment =>
        (comment.commentId || comment.id) === commentId ? {...response.data} : comment
      ));
    } catch (error: unknown) {
      console.error("Error liking comment:", error);
      const msg = axios.isAxiosError(error) ? (error.response?.data as { message?: string } | undefined)?.message : undefined;
      toast({
        title: "Action failed",
        description: msg || "Could not update like.",
        variant: "destructive",
      });
    }
  };

  const handleReply = async (commentId: string, content: string) => {
    if (!id) return false;
    if (!user?.email) {
      toast({
        title: "Login required",
        description: "Please sign in to reply.",
        variant: "destructive",
      });
      return false;
    }
    
    try {
      const response = await axios.post(
        `${API_BASE}/idea-api/ideas/${id}/comments/${commentId}/replies`,
        {
          author: user.name || user.email,
          content,
          email: user.email
        }
      );
      
      // Update the comment with the new reply - use a copy to avoid React rendering issues
      setComments((prev) => prev.map(comment =>
        (comment.commentId || comment.id) === commentId ? {...response.data} : comment
      ));
      return true;
    } catch (error: unknown) {
      console.error("Error adding reply:", error);
      const msg = axios.isAxiosError(error) ? (error.response?.data as { message?: string } | undefined)?.message : undefined;
      toast({
        title: "Failed to post reply",
        description: msg || "Please try again.",
        variant: "destructive",
      });
      return false;
    }
  };

  // Handle file upload for attachments
  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !user?.email || !id) return;

    setUploadingFile(true);
    
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('email', user.email);
      formData.append('name', file.name);
      formData.append('type', file.type);

      const response = await axios.post(
        `${API_BASE}/idea-api/ideas/${id}/attachments`,
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        }
      );

      // Update the idea with new attachment
      setIdea(prev => prev ? {
        ...prev,
        attachments: [...(prev.attachments || []), response.data]
      } : prev);

      setShowAddAttachment(false);
    } catch (error) {
      console.error("Error uploading file:", error);
    } finally {
      setUploadingFile(false);
    }
  };

  // Handle attachment deletion
  const handleDeleteAttachment = async (index: number) => {
    if (!user?.email || !id) return;

    try {
      await axios.delete(
        `${API_BASE}/idea-api/ideas/${id}/attachments/${index}`,
        { data: { email: user.email } }
      );

      // Update the idea by removing the attachment
      setIdea(prev => prev ? {
        ...prev,
        attachments: prev.attachments?.filter((_, i) => i !== index) || []
      } : prev);
    } catch (error) {
      console.error("Error deleting attachment:", error);
    }
  };

  // Handle adding a new link
  const handleAddLink = async () => {
    if (!user?.email || !id || !newLink.title || !newLink.url) return;

    try {
      const response = await axios.post(
        `${API_BASE}/idea-api/ideas/${id}/links`,
        {
          ...newLink,
          email: user.email
        }
      );

      // Update the idea with new link
      setIdea(prev => prev ? {
        ...prev,
        links: [...(prev.links || []), response.data]
      } : prev);

      setNewLink({ title: '', description: '', url: '', accessLevel: 'public' });
      setShowAddLink(false);
    } catch (error) {
      console.error("Error adding link:", error);
    }
  };

  // Handle link deletion
  const handleDeleteLink = async (index: number) => {
    if (!user?.email || !id) return;

    try {
      await axios.delete(
        `${API_BASE}/idea-api/ideas/${id}/links/${index}`,
        { data: { email: user.email } }
      );

      // Update the idea by removing the link
      setIdea(prev => prev ? {
        ...prev,
        links: prev.links?.filter((_, i) => i !== index) || []
      } : prev);
    } catch (error) {
      console.error("Error deleting link:", error);
    }
  };

  // Check if user can edit (creator, team member, or collaborator)
  const userEmailLower = user?.email?.toLowerCase();
  const canEdit = Boolean(userEmailLower && (
    userEmailLower === idea?.addedByEmail?.toLowerCase() ||
    idea?.team?.some(member => member.email?.toLowerCase() === userEmailLower) ||
    idea?.collaborators?.some(c => c?.toLowerCase() === userEmailLower)
  ));

  // Safely determine which image to use
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: idea.title, url });
      else await navigator.clipboard.writeText(url);
    } catch {
      /* share sheet dismissed */
    }
  };

  const accent = { "--lx-accent": "var(--lime)" } as CSSProperties;

  if (loading) {
    return (
      <div className="page-shell lx dt" style={accent}>
        <div className="lx-section"><div className="lx-loading">Loading idea</div></div>
      </div>
    );
  }

  const stage = Math.min(Math.max(idea.stage || 1, 1), stageLabels.length);
  const mappedComments = (comments || []).map((comment) => {
    const c = comment && typeof comment === "object" ? comment : {};
    return {
      id: c.commentId || c.id || `temp-${Math.random().toString(36).substring(7)}`,
      author: c.author || "Anonymous",
      avatar: "",
      content: c.content || "",
      timestamp: c.createdAt ? new Date(c.createdAt).toLocaleString() : "",
      likes: c.likes?.length || 0,
      isLiked: hasUpvoted(c.likes, user?.email),
      replies: (c.replies || []).map((reply) => {
        const r = reply && typeof reply === "object" ? reply : {};
        return {
          id: r.replyId || r.id || `temp-reply-${Math.random().toString(36).substring(7)}`,
          author: r.author || "Anonymous",
          avatar: "",
          content: r.content || "",
          timestamp: r.createdAt ? new Date(r.createdAt).toLocaleString() : "",
          likes: r.likes?.length || 0,
          isLiked: hasUpvoted(r.likes, user?.email),
        };
      }),
    };
  });
  const links: IdeaLinkItem[] = idea.links || [];

  return (
    <div className="page-shell lx dt" style={accent}>
      <PageHero
        kind="document"
        eyebrow={`Idea / ${stageLabels[stage - 1]}`}
        title={idea.title}
        description={idea.description}
        backLink={{ label: "Ideas", to: `/ideas#idea-${idea.ideaId}` }}
        stats={[
          { value: String(idea.upvotes || 0), label: "Upvotes" },
          { value: String(comments?.length || 0), label: "Comments" },
          { value: `${stage} / ${stageLabels.length}`, label: "Stage" },
        ]}
      />

      <section className="lx-section dt-grid">
        <div className="dt-main">
          <figure className="dt-figure dt-cover">
            <CardCover title={idea.title} image={idea.titleImage} />
          </figure>

          {problem && (
            <Link to={`/problems/${problem.problemId}`} className="dt-answers">
              <span>Answers the problem</span>
              <b>{problem.title}</b>
              <em>Read the problem ↗</em>
            </Link>
          )}

          <div className="dt-stages" aria-label={`Stage ${stage} of ${stageLabels.length}: ${stageLabels[stage - 1]}`}>
            <div className="dt-stages-head">
              <span>Where it stands</span>
              <b>{String(stage).padStart(2, "0")} / {stageLabels[stage - 1]}</b>
            </div>
            <ol>
              {stageLabels.map((label, i) => (
                <li key={label} className={i + 1 < stage ? "is-done" : i + 1 === stage ? "is-on" : ""} title={label}>
                  <i />
                </li>
              ))}
            </ol>
          </div>

          {idea.startupStatus?.isWorthy && !idea.startupStatus?.hasStartupCreated && (
            <StartupPromoCard
              ideaId={idea.ideaId}
              worthinessLevel={
                idea.startupStatus.level === "high" ||
                idea.startupStatus.level === "medium" ||
                idea.startupStatus.level === "low"
                  ? idea.startupStatus.level
                  : "low"
              }
            />
          )}

          <div className="dt-fields">
            <section className="dt-field">
              <span>01</span>
              <div>
                <h3>Target customers</h3>
                <p>{idea.targetCustomers || "Not specified yet."}</p>
              </div>
            </section>

            {(links.length > 0 || canEdit) && (
              <section className="dt-field">
                <span>02</span>
                <div>
                  <div className="dt-field-head">
                    <h3>Links</h3>
                    {canEdit && (
                      <Dialog open={showAddLink} onOpenChange={setShowAddLink}>
                        <DialogTrigger asChild>
                          <button type="button" className="lx-textbtn">Add link ↗</button>
                        </DialogTrigger>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>Add a link</DialogTitle>
                          </DialogHeader>
                          <div className="space-y-4">
                            <div>
                              <label className="block text-sm font-medium mb-2">Title</label>
                              <Input value={newLink.title} onChange={(e) => setNewLink({ ...newLink, title: e.target.value })} placeholder="e.g. GitHub repository" />
                            </div>
                            <div>
                              <label className="block text-sm font-medium mb-2">URL</label>
                              <Input value={newLink.url} onChange={(e) => setNewLink({ ...newLink, url: e.target.value })} placeholder="https://..." />
                            </div>
                            <div>
                              <label className="block text-sm font-medium mb-2">Description (optional)</label>
                              <Textarea value={newLink.description} onChange={(e) => setNewLink({ ...newLink, description: e.target.value })} placeholder="What is behind this link?" />
                            </div>
                            <div>
                              <label className="block text-sm font-medium mb-2">Who can see it</label>
                              <Select value={newLink.accessLevel} onValueChange={(value) => setNewLink({ ...newLink, accessLevel: value })}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="public">Everyone</SelectItem>
                                  <SelectItem value="team">Team members</SelectItem>
                                  <SelectItem value="creator">Only you</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="flex gap-2">
                              <Button onClick={handleAddLink} className="flex-1">Add link</Button>
                              <Button variant="outline" onClick={() => setShowAddLink(false)}>Cancel</Button>
                            </div>
                          </div>
                        </DialogContent>
                      </Dialog>
                    )}
                  </div>
                  {links.length > 0 ? (
                    <ul className="dt-links">
                      {links.slice(0, showAllLinks ? links.length : 4).map((link, index) => {
                        const href = safeExternalUrl(link.url);
                        return (
                          <li key={index}>
                            {href ? (
                              <a href={href} target="_blank" rel="noopener noreferrer">
                                <b>{link.title}</b>
                                {link.description && <small>{link.description}</small>}
                                <em>{link.accessLevel === "public" ? "Open" : link.accessLevel} ↗</em>
                              </a>
                            ) : (
                              <div>
                                <b>{link.title}</b>
                                {link.description && <small>{link.description}</small>}
                              </div>
                            )}
                            {canEdit && (
                              <button type="button" className="lx-textbtn dt-danger" onClick={() => handleDeleteLink(index)}>Remove</button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p>No links yet. Add the repo, a demo or the pitch deck.</p>
                  )}
                  {links.length > 4 && (
                    <button type="button" className="lx-textbtn" onClick={() => setShowAllLinks(!showAllLinks)}>
                      {showAllLinks ? "Show fewer" : `Show all ${links.length}`}
                    </button>
                  )}
                </div>
              </section>
            )}
          </div>
        </div>

        <aside className="dt-side">
          <div className="dt-card">
            <div className="dt-vote">
              <UpvoteButton upvotes={idea.upvotes || 0} hasUpvoted={hasUpvoted(idea.upvotedBy, user?.email)} onClick={() => handleUpvote(idea.ideaId)} />
              <span>{idea.upvotes === 1 ? "person backs this" : "people back this"}</span>
            </div>
            <dl className="dt-facts">
              <div><dt>Stage</dt><dd>{stageLabels[stage - 1]}</dd></div>
              {idea.mentor && <div><dt>Mentor</dt><dd>{idea.mentor}</dd></div>}
              <div><dt>Discussion</dt><dd>{comments?.length || 0} {comments?.length === 1 ? "comment" : "comments"}</dd></div>
            </dl>

            {idea.team?.length > 0 && (
              <div className="dt-team">
                <span>Team</span>
                <ul>
                  {idea.team.map((member, index) => (
                    <li key={index}>
                      <i aria-hidden="true">{member.name?.split(" ").map((n: string) => n[0]).join("").slice(0, 2) || "?"}</i>
                      <div><b>{member.name}</b><small>{member.role || "Team member"}</small></div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="dt-actions">
              {user?.email?.toLowerCase() === idea.addedByEmail?.toLowerCase() && stage < stageLabels.length ? (
                <button type="button" className="lx-cta" onClick={() => setShowStageTransition(true)}>
                  Advance to {stageLabels[stage]} ↗
                </button>
              ) : idea.contact ? (
                <a href={`tel:${idea.contact}`} className="lx-cta">Contact the team ↗</a>
              ) : null}
              <button type="button" className="lx-textbtn" onClick={share}>Share ↗</button>
            </div>

            {import.meta.env.VITE_DEBUG_MODE === "true" && user?.email?.toLowerCase() === idea.addedByEmail?.toLowerCase() && (
              <div className="dt-debug">
                <span>Debug: reset stage</span>
                {[5, 6, 7, 8].map((n) => (
                  <button key={n} type="button" onClick={() => handleResetStage(n)}>{n}</button>
                ))}
                <button type="button" onClick={() => window.location.reload()}>Reload</button>
              </div>
            )}
          </div>
        </aside>
      </section>

      <section className="lx-section dt-discussion">
        <div className="lx-sec-head">
          <span>Discussion / {comments?.length || 0}</span>
          <h2>What people think</h2>
        </div>
        <CommentSection comments={mappedComments} onAddComment={handleAddComment} onLikeComment={handleLikeComment} onReply={handleReply} />
      </section>

      {showStageTransition && (
        <div className="dt-modal" onClick={(e) => { if (e.target === e.currentTarget) setShowStageTransition(false); }}>
          <div className="dt-modal-panel" onClick={(e) => e.stopPropagation()}>
            <StageTransitionModal
              ideaId={idea.ideaId}
              currentStage={idea.stage}
              targetStage={idea.stage + 1}
              onComplete={handleStageTransitionComplete}
              onCancel={() => setShowStageTransition(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
